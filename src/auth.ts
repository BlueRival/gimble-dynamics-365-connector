// Sign-in and token refresh, written from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (authorize, token, refresh, PKCE)
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/authenticate-oauth (the user_impersonation scope
// of an environment)
// There is no endpoint that revokes a refresh token.
import {
  type AuthContext,
  type BrowserSignIn,
  type ConnectorAuth,
  type Credentials,
  fail,
  type Outcome,
} from '@gimble/core/connector';
import { anyDirectory, authorizeUrl, environmentOf } from './api.js';
import type { Options } from './options.js';
import { clientCredentials, renewOwnApp, withCertificate } from './own-app.js';
import { environmentHelp, environmentUrl as addressField } from './profile.js';
import { answerTo, apply, askToken, type Form, signedIn } from './token.js';

/** The scopes to ask for: the environment as the user, and a refresh token. */
const scopesOf = (environmentUrl: string) => `${environmentUrl}/user_impersonation offline_access openid`;

/** The application of the operator. */
interface App {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** Asks for a token of an environment for the person who signed in. */
const tokenFrom =
  ({ clientId, clientSecret }: App) =>
  async (ctx: AuthContext, address: string, asked: Form): Promise<Outcome<Credentials>> => {
    const environmentUrl = environmentOf(address);
    if (environmentUrl === undefined) return fail('auth_required', 'The sign-in names no environment. Sign in again.');
    const client = { client_id: clientId, client_secret: clientSecret, scope: scopesOf(environmentUrl) };
    return askToken(ctx, { directory: anyDirectory, form: { ...asked, ...client }, attributes: { environmentUrl } });
  };

/** The sign-in of a person in the environment they name, which comes back with `code` and `state`. */
const browserSignIn = (clientId: string, token: ReturnType<typeof tokenFrom>): BrowserSignIn => ({
  fields: [addressField],
  pkce: true,
  authorizationUrl: ({ returnUrl, state, pkceChallenge, values }) => {
    const environmentUrl = environmentOf(answerTo(addressField, values));
    if (environmentUrl === undefined) {
      const issues = [{ path: addressField.key, message: environmentHelp }];
      return fail('validation_failed', environmentHelp, { issues });
    }
    const pkce = pkceChallenge === undefined ? {} : { code_challenge: pkceChallenge, code_challenge_method: 'S256' };
    const scope = scopesOf(environmentUrl);
    const query = { response_type: 'code', client_id: clientId, redirect_uri: returnUrl, state, scope };
    return { ok: true, value: `${authorizeUrl}?${new URLSearchParams({ ...query, ...pkce }).toString()}` };
  },
  exchange: async (ctx, { returnUrl, returned, pkceVerifier, values }) => {
    const verifier = pkceVerifier === undefined ? {} : { code_verifier: pkceVerifier };
    const code = returned['code'] ?? '';
    const form = { grant_type: 'authorization_code', code, redirect_uri: returnUrl, ...verifier };
    const got = await token(ctx, answerTo(addressField, values), form);
    return got.ok ? signedIn(ctx, got.value) : got;
  },
});

/** The sign-in of a person, when the options have the id and secret of an application. */
function withApp({ clientId, clientSecret }: Options) {
  if (clientId === undefined || clientSecret === undefined) return undefined;
  const token = tokenFrom({ clientId, clientSecret });
  return { token, oauth: browserSignIn(clientId, token) };
}

/** The ways to sign in: an application of the customer always, and the browser when the options have one. */
export function authFor(options: Options): ConnectorAuth {
  const app = withApp(options);
  return {
    apply,
    clientCredentials,
    certificate: withCertificate,
    ...(app === undefined ? {} : { oauth: app.oauth }),
    refresh: async (ctx, credentials) => {
      const renew = renewOwnApp(credentials);
      if (renew !== undefined) return renew(ctx);
      if (app === undefined || credentials.kind !== 'oauth' || credentials.refreshToken === undefined) {
        return fail('auth_required', 'These credentials cannot be refreshed. Sign in again.');
      }
      const form = { grant_type: 'refresh_token', refresh_token: credentials.refreshToken };
      return app.token(ctx, answerTo(addressField, credentials.attributes), form);
    },
  };
}
