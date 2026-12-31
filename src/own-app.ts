// The sign-ins of an application that the customer registered in their own directory, with a client secret or with a
// certificate. No person signs in, and there is no refresh token, so the connector keeps the answers with the
// credentials and asks for each new token with them. Written from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow (both token requests)
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/authenticate-oauth (the scope
// `<environment-url>/.default`)
import {
  type AuthContext,
  type Credentials,
  type DirectSignIn,
  fail,
  type InputField,
  type Outcome,
} from '@gimble/core/connector';
import { environmentOf, tokenUrlOf } from './api.js';
import { certificateFrom, keyFrom, signedToken } from './jwt.js';
import * as profile from './profile.js';
import { answerTo, askToken, type Form, signedIn } from './token.js';

const { certificate, clientId, clientSecret, directoryId, environmentUrl, privateKey } = profile;
const guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const refuse = ({ key, label }: InputField, message: string) =>
  fail('validation_failed', `This answer is not valid: ${label}.`, { issues: [{ path: key, message }] });

/** How the application proves who it is: a part of the token request. */
type Proof = (answers: Form, now: number) => Outcome<Form>;

const bySecret: Proof = (answers) => ({ ok: true, value: { client_secret: answerTo(clientSecret, answers) } });

const byCertificate: Proof = (answers, now) => {
  const read = certificateFrom(answerTo(certificate, answers));
  if (read === undefined) return refuse(certificate, 'Enter the certificate in PEM form.');
  const key = keyFrom(answerTo(privateKey, answers), read);
  if (key === undefined) {
    return refuse(privateKey, 'Enter the RSA private key of this certificate in PEM form, without a passphrase.');
  }
  const audience = tokenUrlOf(answerTo(directoryId, answers));
  const assertion = signedToken(read, key, { clientId: answerTo(clientId, answers), audience, now });
  const type = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer';
  return { ok: true, value: { client_assertion_type: type, client_assertion: assertion } };
};

const refusals: ReadonlySet<string> = new Set(['auth_required', 'rejected']);

/** Asks for a token. A refusal is always about the answers, since the application is the customer's own. */
async function ask(ctx: AuthContext, attributes: Form, prove: Proof): Promise<Outcome<Credentials>> {
  const proof = prove(attributes, ctx.clock.now());
  if (!proof.ok) return proof;
  const form = {
    grant_type: 'client_credentials',
    client_id: answerTo(clientId, attributes),
    scope: `${answerTo(environmentUrl, attributes)}/.default`,
    ...proof.value,
  };
  const got = await askToken(ctx, { directory: answerTo(directoryId, attributes), form, attributes });
  if (got.ok || !refusals.has(got.error.code)) return got;
  return { ...got, error: { ...got.error, code: 'auth_required', message: profile.refusedApp } };
}

const noUser: ReadonlySet<string> = new Set(['auth_required', 'permission_denied']);

const ownApp = (proofs: readonly InputField[], prove: Proof): DirectSignIn => ({
  fields: [directoryId, environmentUrl, clientId, ...proofs],
  signIn: async (ctx, values) => {
    const answers = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
    if (!guid.test(answerTo(directoryId, answers))) return refuse(directoryId, profile.directoryHelp);
    const environment = environmentOf(answerTo(environmentUrl, answers));
    if (environment === undefined) return refuse(environmentUrl, profile.environmentHelp);
    const token = await ask(ctx, { ...answers, [environmentUrl.key]: environment }, prove);
    if (!token.ok) return token;
    const got = await signedIn(ctx, token.value);
    if (got.ok || !noUser.has(got.error.code)) return got;
    return { ...got, error: { ...got.error, message: profile.noApplicationUser } };
  },
});

/** The application of the customer, with a client secret. */
export const clientCredentials = ownApp([clientSecret], bySecret);

/** The application of the customer, with a certificate. */
export const withCertificate = ownApp([certificate, privateKey], byCertificate);

/** Asks for the next token. Undefined when the credentials are not from an application of the customer. */
export function renewOwnApp({ attributes }: Credentials) {
  if (attributes[directoryId.key] === undefined) return undefined;
  const prove = attributes[clientSecret.key] === undefined ? byCertificate : bySecret;
  return (ctx: AuthContext) => ask(ctx, attributes, prove);
}
