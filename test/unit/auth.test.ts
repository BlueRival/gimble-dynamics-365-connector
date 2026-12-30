import { describe, expect, it } from 'vitest';
import { authFor } from '../../src/auth.js';
import { classify, classifyToken } from '../../src/classify.js';
import { authContext, fakeHttp } from './http.js';

const environmentUrl = 'https://example.crm4.dynamics.com';
const attributes = { environmentUrl };
const made = authFor({ clientId: 'client-1', clientSecret: 'secret-1' });
if (!made.oauth || !made.refresh) throw new Error('oauth');
const auth = { ...made.oauth, refresh: made.refresh };
const scope = `${environmentUrl}/user_impersonation`;
const token = { access_token: 'access-1', refresh_token: 'refresh-2', expires_in: 3600, scope };
const who = { OrganizationId: '0A1B2C3D-1111-4222-8333-444455556666', UserId: 'x', BusinessUnitId: 'y' };
const back = { returnUrl: 'https://a.test/cb', returned: { code: 'code-1' }, values: { environmentUrl } };

/** The sign-in page for the address that a person typed. */
const page = (typed: string) => {
  const values = { environmentUrl: typed };
  return auth.authorizationUrl({ returnUrl: 'https://a.test/cb', state: 's1', pkceChallenge: 'c1', values });
};
const scopeAt = (typed: string) => {
  const made = page(typed);
  return made.ok ? new URL(made.value).searchParams.get('scope') : made.error.code;
};

describe('the address of an environment', () => {
  it('can be the address of any page of it', () => {
    const typed = [`${environmentUrl}/main.aspx?appid=1`, ' example.crm4.dynamics.com ', environmentUrl];
    expect(typed.map(scopeAt)).toEqual(typed.map(() => `${scope} offline_access openid`));
  });

  it.each([
    '',
    'https://example.crm4.dynamics.com.evil.test',
    'http://example.crm4.dynamics.com',
    'https://evil.test/example.crm4.dynamics.com',
    'https://example.crm4.dynamics.com:8443',
    'https://user@evil.test',
  ])('is refused when it is "%s"', (typed) => {
    const got = page(typed);
    expect(got.ok ? undefined : got.error.issues?.[0]?.path).toBe('environmentUrl');
  });
});

describe('auth', () => {
  it('asks for the environment, a refresh token and PKCE', () => {
    const made = page(environmentUrl);
    const url = new URL(made.ok ? made.value : '');
    expect(auth.pkce).toBe(true);
    expect(auth.fields.map(({ key }) => key)).toEqual(['environmentUrl']);
    expect(url.origin + url.pathname).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize');
    expect(url.searchParams.get('scope')).toBe(`${scope} offline_access openid`);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('exchanges the code, then reads the organization at the API host', async () => {
    const { http, sent } = fakeHttp([token, who]);
    const got = await auth.exchange(authContext(http), { ...back, pkceVerifier: 'v1' });
    expect(sent[0]?.body).toMatchObject({ value: { code: 'code-1', code_verifier: 'v1', client_secret: 'secret-1' } });
    expect(sent[1]).toMatchObject({
      url: 'https://example.api.crm4.dynamics.com/api/data/v9.2/WhoAmI',
      headers: { authorization: 'Bearer access-1', 'odata-version': '4.0' },
    });
    expect(got).toMatchObject({ ok: true, value: { tenant: { tenantId: '0a1b2c3d-1111-4222-8333-444455556666' } } });
  });

  it('keeps the environment and the new refresh token on a refresh', async () => {
    const { http, sent } = fakeHttp([token]);
    const old = { kind: 'oauth', accessToken: 'a', refreshToken: 'refresh-1', attributes } as const;
    const got = await auth.refresh(authContext(http), old);
    expect(sent[0]?.body).toMatchObject({ value: { grant_type: 'refresh_token', refresh_token: 'refresh-1' } });
    expect(got).toMatchObject({
      ok: true,
      value: { refreshToken: 'refresh-2', accessTokenExpiresAt: '2026-01-01T01:00:00.000Z', attributes },
    });
  });

  it('sends the secret nowhere when the environment is not known', async () => {
    const { http, sent } = fakeHttp([]);
    const got = await auth.exchange(authContext(http), {
      ...back,
      values: { environmentUrl: 'https://evil.test' },
    });
    expect(got.ok || got.error.code).toBe('auth_required');
    expect(sent).toEqual([]);
  });
});

const answer = (status: number, body: object) => ({ status, headers: {}, bodyText: JSON.stringify(body) });

describe('classify', () => {
  it.each([
    [400, '0x80048408', 'validation_failed'],
    [403, '0x80040220', 'permission_denied'],
    [404, '0x80040217', 'not_found'],
    [405, '', 'rejected'],
    [412, '0x80060882', 'conflict'],
    [500, '0x80040333', 'duplicate'],
    [412, '0x80040333', 'duplicate'],
    [502, '', 'unavailable'],
  ])('reads %i %s as %s, and keeps the words of the vendor out of it', (status, code, unified) => {
    const got = classify(answer(status, { error: { code, message: 'About Ada Example' } }));
    expect(got.kind === 'error' && got.error.code).toBe(unified);
    expect(got.kind === 'error' && got.error.message).not.toContain('Ada');
  });

  it('waits as long as an answer asks, and as long as core chooses when it asks for nothing', () => {
    const asked = { ...answer(429, {}), headers: { 'retry-after': '3' } };
    expect(classify(asked)).toMatchObject({ kind: 'retry', reason: 'rate_limited', afterMs: 3000 });
    expect(classify(answer(503, {}))).toEqual({ kind: 'retry', reason: 'unavailable', diagnostic: {} });
  });

  it('retries a 429, whichever address gave it', () => {
    const limited = answer(429, { error: { code: '0x80072322', message: 'limit' } });
    expect([classify(limited).kind, classifyToken(answer(429, { error: 'x' })).kind]).toEqual(['retry', 'retry']);
  });

  it('tells a user who has to sign in again from an application that is set up wrong', () => {
    const codeOf = (error: string) => {
      const got = classifyToken(answer(400, { error }));
      return got.kind === 'error' && got.error.code;
    };
    expect(['invalid_grant', 'interaction_required', 'invalid_client'].map(codeOf)).toEqual([
      'auth_required',
      'auth_required',
      'rejected',
    ]);
  });
});
