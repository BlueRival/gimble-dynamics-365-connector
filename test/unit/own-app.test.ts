import { constants, createHash, verify, X509Certificate } from 'node:crypto';
import { Instant } from '@gimble/core';
import { type Credentials, fail, type HttpClient, parseJson } from '@gimble/core/connector';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { authFor } from '../../src/auth.js';
import { authContext, fakeHttp } from './http.js';
import { certificatePem, curvePem, otherPem, privatePem, publicKey } from './rsa.js';

const environmentUrl = 'https://example.crm4.dynamics.com';
const directoryId = '0a1b2c3d-9999-4222-8333-444455556666';
const address = `https://login.microsoftonline.com/${directoryId}/oauth2/v2.0/token`;
const app = { directoryId, environmentUrl, clientId: 'client-2' };
const answers = {
  clientCredentials: { ...app, clientSecret: 'secret-2' },
  certificate: { ...app, certificate: certificatePem.trim(), privateKey: privatePem.trim() },
} as const;
const methods = ['clientCredentials', 'certificate'] as const;
const token = { token_type: 'Bearer', expires_in: 3600, access_token: 'access-1' };
const who = { OrganizationId: '0A1B2C3D-1111-4222-8333-444455556666', UserId: 'x', BusinessUnitId: 'y' };
const accessTokenExpiresAt = Instant.parse('2026-01-01T01:00:00.000Z');
const kept = (method: (typeof methods)[number]): Credentials => ({
  kind: 'oauth',
  accessToken: 'access-1',
  accessTokenExpiresAt,
  attributes: answers[method],
});

function own(method: (typeof methods)[number]) {
  const { refresh, ...auth } = authFor({});
  const way = auth[method];
  if (!way || !refresh) throw new Error(method);
  const signIn = (http: HttpClient, values: Readonly<Record<string, string>>) => way.signIn(authContext(http), values);
  return { fields: way.fields.map(({ key }) => key), signIn, refresh, oauth: auth.oauth };
}

/** An HTTP client that gives a token and then refuses who the application is. */
function refusing(code: 'permission_denied' | 'auth_required'): HttpClient {
  const { http } = fakeHttp([token]);
  return {
    ...http,
    json: async (request, schema, classify) =>
      request.operation === 'who_am_i' ? fail(code, 'no') : http.json(request, schema, classify),
  };
}

describe.each(methods)('an application of the customer: %s', (method) => {
  it('is offered without an application of the operator, and the sign-in in the browser is not', () => {
    const { fields, oauth } = own(method);
    expect(oauth).toBeUndefined();
    expect(fields).toEqual(Object.keys(answers[method]));
  });

  it('asks the directory of the customer for a token, reads the organization and keeps the answers', async () => {
    const { http, sent } = fakeHttp([token, who]);
    const got = await own(method).signIn(http, { ...answers[method], environmentUrl: `${environmentUrl}/main.aspx` });
    expect(sent.map(({ url }) => url)).toEqual([address, 'https://example.api.crm4.dynamics.com/api/data/v9.2/WhoAmI']);
    const scope = `${environmentUrl}/.default`;
    expect(sent[0]?.body).toMatchObject({ value: { grant_type: 'client_credentials', client_id: 'client-2', scope } });
    const tenant = { tenantId: '0a1b2c3d-1111-4222-8333-444455556666', attributes: {} };
    expect(got).toEqual({ ok: true, value: { credentials: kept(method), tenant } });
  });

  it('gets the next token with the kept answers', async () => {
    const { http, sent } = fakeHttp([{ ...token, access_token: 'access-2' }]);
    const got = await own(method).refresh(authContext(http), kept(method));
    expect(sent.map(({ url }) => url)).toEqual([address]);
    expect(got).toEqual({ ok: true, value: { ...kept(method), accessToken: 'access-2' } });
  });

  it.each([
    ['directoryId', 'organizations'],
    ['directoryId', '../common'],
    ['environmentUrl', 'https://evil.test'],
  ])('names the field when %s is "%s", and sends nothing', async (path, value) => {
    const { http, sent } = fakeHttp([]);
    const got = await own(method).signIn(http, { ...answers[method], [path]: value });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path }] } });
    expect(sent).toEqual([]);
  });

  it.each(['invalid_client', 'invalid_request'])('says what to check when the CRM answers %s', async (error) => {
    const got = await own(method).signIn(fakeHttp([{ error }]).http, answers[method]);
    expect(got).toMatchObject({ ok: false, error: { code: 'auth_required' } });
    expect(!got.ok && got.error.message).toContain('directory');
  });

  it.each(['permission_denied', 'auth_required'] as const)(
    'says to check the application user when the environment answers %s',
    async (code) => {
      const got = await own(method).signIn(refusing(code), answers[method]);
      expect(got).toMatchObject({ ok: false, error: { code } });
      expect(!got.ok && got.error.message).toContain('application user');
    },
  );

  it('does not blame the values when the CRM is down', async () => {
    const down: HttpClient = { ...fakeHttp([]).http, json: async () => Promise.resolve(fail('unavailable', 'down')) };
    const got = await own(method).signIn(down, answers[method]);
    expect(got).toMatchObject({ ok: false, error: { code: 'unavailable', message: 'down' } });
  });

  it('needs new answers when the CRM refuses the next token', async () => {
    const got = await own(method).refresh(authContext(fakeHttp([{ error: 'invalid_client' }]).http), kept(method));
    expect(got.ok || got.error.code).toBe('auth_required');
  });
});

describe('client credentials', () => {
  it('sends the secret in the body', async () => {
    const { http, sent } = fakeHttp([token, who]);
    await own('clientCredentials').signIn(http, answers.clientCredentials);
    expect(sent[0]?.body).toMatchObject({ kind: 'form', value: { client_secret: 'secret-2' } });
  });
});

describe('certificate', () => {
  /** The signed token that was sent, taken apart. */
  async function sentWith(values: Readonly<Record<string, string>>) {
    const { http, sent } = fakeHttp([token, who]);
    await own('certificate').signIn(http, values);
    const body = sent[0]?.body;
    const form = body?.kind === 'form' ? body.value : {};
    const [head = '', claims = '', signature = ''] = String(form['client_assertion']).split('.');
    const read = (part: string) => parseJson(Buffer.from(part, 'base64url').toString(), z.looseObject({}));
    const key = { key: publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 };
    const valid = verify('sha256', Buffer.from(`${head}.${claims}`), key, Buffer.from(signature, 'base64url'));
    return { form, head: read(head), claims: read(claims), valid };
  }

  it('signs a token that names the certificate and lasts five minutes', async () => {
    const { form, head, claims, valid } = await sentWith(answers.certificate);
    expect(form['client_assertion_type']).toBe('urn:ietf:params:oauth:client-assertion-type:jwt-bearer');
    const thumbprint = createHash('sha256').update(new X509Certificate(certificatePem).raw).digest('base64url');
    expect(head).toEqual({ ok: true, value: { alg: 'PS256', typ: 'JWT', 'x5t#S256': thumbprint } });
    const now = Date.parse('2026-01-01T00:00:00Z') / 1000;
    const jti = expect.stringMatching(/^[0-9a-f-]{36}$/);
    const who = { aud: address, iss: 'client-2', sub: 'client-2' };
    expect(claims).toEqual({ ok: true, value: { ...who, jti, iat: now, nbf: now, exp: now + 300 } });
    expect(valid).toBe(true);
  });

  it('takes a certificate and a key that lost their line breaks in a form field', async () => {
    const flat = (text: string) => text.replaceAll('\n', ' ');
    const values = { ...app, certificate: flat(certificatePem), privateKey: flat(privatePem) };
    expect((await sentWith(values)).valid).toBe(true);
  });

  it.each([
    ['certificate', 'nonsense'],
    ['certificate', '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'],
    ['privateKey', 'nonsense'],
    ['privateKey', '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----'],
    ['privateKey', curvePem],
    ['privateKey', otherPem],
  ])('names the field of a wrong %s, and sends nothing (%#)', async (path, value) => {
    const { http, sent } = fakeHttp([]);
    const got = await own('certificate').signIn(http, { ...answers.certificate, [path]: value });
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path }] } });
    expect(sent).toEqual([]);
  });
});

describe('the sign-in of a person', () => {
  it('cannot be renewed without the application of the operator', async () => {
    const { http, sent } = fakeHttp([]);
    const person: Credentials = {
      kind: 'oauth',
      accessToken: 'a',
      refreshToken: 'r',
      attributes: { environmentUrl },
    };
    const got = await own('certificate').refresh(authContext(http), person);
    expect([got.ok || got.error.code, sent]).toEqual(['auth_required', []]);
  });
});
