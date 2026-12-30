// Sign-in and token refresh, written from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (authorize, token, refresh, PKCE)
// authenticate-oauth (the user_impersonation scope
// of an environment)
// webapi/reference/whoami (the organization id)
// There is no endpoint that revokes a refresh token.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import {
  type AuthContext,
  type BrowserSignIn,
  type ConnectorAuth,
  Credentials,
  fail,
  type HttpRequest,
  type Outcome,
  SignedIn,
} from '@gimble/core/connector';
import { authorizeUrl, environmentOf, rest, tokenUrl, versionHeaders } from './api.js';
import { classify, classifyToken } from './classify.js';
import type { Options } from './options.js';
import { environmentUrl as addressField } from './profile.js';
import { Token, WhoAmI } from './vendor/auth.js';

/** The scopes to ask for: the environment as the user, and a refresh token. */
const scopesOf = (environmentUrl: string) => `${environmentUrl}/user_impersonation offline_access openid`;

/** How the credentials go on a request. */
export function apply(credentials: Credentials) {
  const token = credentials.kind === 'oauth' ? credentials.accessToken : credentials.apiKey;
  return { headers: { ...versionHeaders, authorization: `Bearer ${token}` } };
}

function credentialsOf(ctx: AuthContext, token: Token, environmentUrl: string): Credentials {
  return Credentials.parse({
    kind: 'oauth',
    accessToken: token.access_token,
    accessTokenExpiresAt: new Date(ctx.clock.now() + token.expires_in * 1000).toISOString(),
    attributes: { environmentUrl },
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
    ...(token.scope === undefined ? {} : { scopes: token.scope.split(' ').filter((scope) => scope !== '') }),
  });
}

/** Reads which organization the credentials reach. */
async function organization(ctx: AuthContext, credentials: Credentials): Promise<Outcome<SignedIn>> {
  const request: HttpRequest = {
    method: 'GET',
    url: rest(credentials, 'WhoAmI'),
    operation: 'who_am_i',
    retrySafe: true,
    auth: 'none',
  };
  const got = await ctx.http.json({ ...request, ...apply(credentials) }, WhoAmI, classify);
  if (!got.ok) return got;
  const tenant = { tenantId: got.value.value.OrganizationId.toLowerCase(), attributes: {} };
  return { ok: true, value: SignedIn.parse({ credentials, tenant }) };
}

type Form = Readonly<Record<string, string>>;

/** Asks the token address for a token of an environment. */
function tokenFrom({ clientId, clientSecret }: Options) {
  return async (ctx: AuthContext, address: string | undefined, form: Form): Promise<Outcome<Credentials>> => {
    const environmentUrl = environmentOf(address ?? '');
    if (environmentUrl === undefined) return fail('auth_required', 'The sign-in names no environment. Sign in again.');
    const client = { client_id: clientId, client_secret: clientSecret, scope: scopesOf(environmentUrl) };
    const request: HttpRequest = {
      method: 'POST',
      url: tokenUrl,
      operation: 'oauth.token',
      retrySafe: false,
      auth: 'none',
      body: { kind: 'form', value: { ...form, ...client } },
    };
    const got = await ctx.http.json(request, Token, classifyToken);
    return got.ok ? { ok: true, value: credentialsOf(ctx, got.value.value, environmentUrl) } : got;
  };
}

/** The sign-in of a person in the environment they name, which comes back with `code` and `state`. */
const browserSignIn = (clientId: string, token: ReturnType<typeof tokenFrom>): BrowserSignIn => ({
  fields: [addressField],
  pkce: true,
  authorizationUrl: ({ returnUrl, state, pkceChallenge, values }) => {
    const environmentUrl = environmentOf(values[addressField.key] ?? '');
    if (environmentUrl === undefined) {
      const message = 'Enter an address that ends in dynamics.com, such as https://example.crm.dynamics.com.';
      return fail('validation_failed', message, { issues: [{ path: addressField.key, message }] });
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
    const got = await token(ctx, values[addressField.key], form);
    return got.ok ? organization(ctx, got.value) : got;
  },
});

/** The one way to sign in: through the browser. */
export function authFor(options: Options): ConnectorAuth {
  const token = tokenFrom(options);
  return {
    apply,
    oauth: browserSignIn(options.clientId, token),
    refresh: async (ctx, credentials) => {
      if (credentials.kind !== 'oauth' || credentials.refreshToken === undefined) {
        return fail('auth_required', 'These credentials cannot be refreshed. Sign in again.');
      }
      const form = { grant_type: 'refresh_token', refresh_token: credentials.refreshToken };
      return token(ctx, credentials.attributes['environmentUrl'], form);
    },
  };
}
