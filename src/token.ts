// The token request and what its answer becomes, written from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (the token request and its answer)
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/webapi/reference/whoami (the organization id)
import {
  type AuthContext,
  Credentials,
  type HttpRequest,
  type InputField,
  type Outcome,
  SignedIn,
} from '@gimble/core/connector';
import { rest, tokenUrlOf, versionHeaders } from './api.js';
import { classify, classifyToken } from './classify.js';
import { Token, WhoAmI } from './vendor/auth.js';

export type Form = Readonly<Record<string, string>>;

/** One of the answers. Core lets no sign-in start without the required ones. */
export const answerTo = ({ key }: InputField, answers: Form) => answers[key] ?? '';

/** How the credentials go on a request. */
export function apply(credentials: Credentials) {
  const token = credentials.kind === 'oauth' ? credentials.accessToken : credentials.apiKey;
  return { headers: { ...versionHeaders, authorization: `Bearer ${token}` } };
}

interface TokenRequest {
  /** The directory to ask, or `organizations` for that of the person who signed in. */
  readonly directory: string;
  readonly form: Form;
  /** What the connector needs to use the token, and to ask for the next one. */
  readonly attributes: Form;
}

/** Asks the token address for a token of an environment. */
export async function askToken(
  ctx: AuthContext,
  { directory, form, attributes }: TokenRequest,
): Promise<Outcome<Credentials>> {
  const request: HttpRequest = {
    method: 'POST',
    url: tokenUrlOf(directory),
    operation: 'oauth.token',
    retrySafe: false,
    auth: 'none',
    body: { kind: 'form', value: form },
  };
  const got = await ctx.http.json(request, Token, classifyToken);
  if (!got.ok) return got;
  const token = got.value.value;
  const value = Credentials.parse({
    kind: 'oauth',
    accessToken: token.access_token,
    accessTokenExpiresAt: new Date(ctx.clock.now() + token.expires_in * 1000).toISOString(),
    attributes,
    ...(token.refresh_token === undefined ? {} : { refreshToken: token.refresh_token }),
    ...(token.scope === undefined ? {} : { scopes: token.scope.split(' ').filter((scope) => scope !== '') }),
  });
  return { ok: true, value };
}

/** The credentials with the organization they reach. */
export async function signedIn(ctx: AuthContext, credentials: Credentials): Promise<Outcome<SignedIn>> {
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
