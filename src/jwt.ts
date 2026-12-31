// The signed token that stands for a certificate, written from:
// https://learn.microsoft.com/en-us/entra/identity-platform/certificate-credentials (PS256 with PSS padding; x5t#S256
// is the SHA-256 thumbprint of the certificate; the claims aud, iss, sub, jti, nbf, iat and exp, 5 to 10 minutes long)
import {
  constants,
  createHash,
  createPrivateKey,
  type KeyObject,
  randomUUID,
  sign,
  X509Certificate,
} from 'node:crypto';

const lifeSeconds = 300;
const certificatePem = /-----BEGIN (CERTIFICATE)-----([A-Za-z0-9+/=\s]+)-----END CERTIFICATE-----/;
const keyPem = /-----BEGIN ((?:RSA )?PRIVATE KEY)-----([A-Za-z0-9+/=\s]+)-----END \1-----/;

/** Reads a PEM text. A form field of one line loses its line breaks, so they are made again. */
function read<T>(form: RegExp, text: string, parse: (pem: string) => T): T | undefined {
  const [, label, body] = form.exec(text) ?? [];
  if (label === undefined || body === undefined) return undefined;
  const lines = body.replaceAll(/\s/g, '').replaceAll(/.{64}/g, '$&\n');
  try {
    return parse(`-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`);
  } catch {
    return undefined;
  }
}

/** The certificate in a PEM text, or undefined when there is none. */
export const certificateFrom = (text: string) => read(certificatePem, text, (pem) => new X509Certificate(pem));

/** The RSA key of a certificate in a PEM text, or undefined when it is not that. */
export function keyFrom(text: string, certificate: X509Certificate): KeyObject | undefined {
  const key = read(keyPem, text, (pem) => createPrivateKey(pem));
  return key?.asymmetricKeyType === 'rsa' && certificate.checkPrivateKey(key) ? key : undefined;
}

export interface Claims {
  readonly clientId: string;
  /** The token address the signed token is for. */
  readonly audience: string;
  /** The time in milliseconds. */
  readonly now: number;
}

const part = (value: Readonly<Record<string, string | number>>) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export function signedToken(certificate: X509Certificate, key: KeyObject, claims: Claims): string {
  const iat = Math.floor(claims.now / 1000);
  const { clientId, audience: aud } = claims;
  const thumbprint = createHash('sha256').update(certificate.raw).digest('base64url');
  const head = part({ alg: 'PS256', typ: 'JWT', 'x5t#S256': thumbprint });
  const ends = { nbf: iat, iat, exp: iat + lifeSeconds };
  const body = part({ aud, iss: clientId, sub: clientId, jti: randomUUID(), ...ends });
  const pss = { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST };
  return `${head}.${body}.${sign('sha256', Buffer.from(`${head}.${body}`), pss).toString('base64url')}`;
}
