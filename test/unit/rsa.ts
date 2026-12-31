import { generateKeyPairSync, sign } from 'node:crypto';

/** Keys made for this run, so that no private key is in the repository. */
export const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
export const otherPem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});
export const curvePem = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
});

/** One DER value: a tag, the length, and the content. */
function der(tag: number, ...parts: readonly Buffer[]): Buffer {
  const content = Buffer.concat(parts);
  const length =
    content.length < 128 ? [content.length] : [0x82, Math.floor(content.length / 256), content.length % 256];
  return Buffer.concat([Buffer.from([tag, ...length]), content]);
}

/** The smallest certificate of the key that signs itself: serial, algorithm, names, dates and key. */
function certificateDer(): Buffer {
  const sha256Rsa = der(0x30, Buffer.from('06092a864886f70d01010b0500', 'hex'));
  const name = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from('gimble')))));
  const dates = der(0x30, der(0x17, Buffer.from('260101000000Z')), der(0x17, Buffer.from('360101000000Z')));
  const key = publicKey.export({ type: 'spki', format: 'der' });
  const body = der(0x30, Buffer.from('020101', 'hex'), sha256Rsa, name, dates, name, key);
  const signature = der(0x03, Buffer.from([0]), sign('sha256', body, privateKey));
  return der(0x30, body, sha256Rsa, signature);
}

const lines = certificateDer().toString('base64').replaceAll(/.{64}/g, '$&\n');
export const certificatePem = `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----\n`;
