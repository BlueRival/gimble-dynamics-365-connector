import { Instant, LoggedEmailCreate, LoggedEmailUpdate, RemoteId } from '@gimble/core';
import type { HttpRequest } from '@gimble/core/connector';
import { describe, expect, it } from 'vitest';
import { emails } from '../../src/email.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('00000000-0000-4000-8000-000000000001');
const contact = '00000000-0000-4000-8000-000000000002';
const at = Instant.parse('2026-03-02T09:30:00Z');
const row = { activityid: id, createdon: '2026-06-01T00:00:00Z' };
const bodyOf = (request: HttpRequest | undefined) => (request?.body?.kind === 'json' ? request.body.value : undefined);
const email = {
  subject: 'Hello',
  body: 'a < b',
  at,
  direction: 'outbound',
  from: 'ada@example.test',
  to: ['bo@example.test'],
  cc: ['cy@example.test'],
  links: [{ objectType: 'contact', id: contact }],
};
const create = async (more: object, answers: readonly (object | null)[]) => {
  const { http, sent } = fakeHttp(answers);
  return { got: await emails.create?.(callContext(http), LoggedEmailCreate.parse({ ...email, ...more })), sent };
};

describe('a logged email', () => {
  it('is made as a draft with its people and its time, and completed after', async () => {
    const { got, sent } = await create({}, [row, null, { ...row, actualend: at }]);
    expect(bodyOf(sent[0])).toEqual({
      subject: 'Hello',
      description: 'a &lt; b',
      actualend: at,
      directioncode: true,
      email_activity_parties: [
        { participationtypemask: 1, addressused: 'ada@example.test' },
        { participationtypemask: 2, addressused: 'bo@example.test' },
        { participationtypemask: 3, addressused: 'cy@example.test' },
      ],
      'regardingobjectid_contact_email@odata.bind': `/contacts(${contact})`,
    });
    expect(bodyOf(sent[1])).toEqual({ statecode: 1, statuscode: 2 });
    expect(got?.ok === true ? Date.parse(got.value.at) : got).toBe(Date.parse(at));
  });

  it('is received when it came in, and keeps the HTML it is given', async () => {
    const html = { bodyHtml: '<b>x</b>', direction: 'inbound' };
    const { sent } = await create(html, [row, null, row]);
    expect(bodyOf(sent[0])).toMatchObject({ description: '<b>x</b>', directioncode: false });
    expect(bodyOf(sent[1])).toEqual({ statecode: 1, statuscode: 4 });
  });

  it('is named when it was made and could not be completed', async () => {
    const { got } = await create({}, [row, null, []]);
    expect(got?.ok === false ? got.error.partial : undefined).toEqual([{ objectType: 'email', id }]);
  });

  it('can change its time, direction and record', async () => {
    const { http, sent } = fakeHttp([null, row]);
    const changes = LoggedEmailUpdate.parse({ at, direction: 'inbound', links: email.links });
    await emails.update?.(callContext(http), id, { changes, options: { expectedVersion: 'W/"1"' } });
    expect(bodyOf(sent[0])).toEqual({
      actualend: at,
      directioncode: false,
      'regardingobjectid_contact_email@odata.bind': `/contacts(${contact})`,
    });
    expect(sent[0]?.headers).toMatchObject({ 'if-match': 'W/"1"' });
  });

  it('was at the time it was sent, else at the time it ended, else when it was made', async () => {
    const senton = '2026-01-01T00:00:00Z';
    const read = async (held: object) => {
      const got = await emails.get?.(callContext(fakeHttp([{ ...row, ...held }]).http), id, {});
      return got?.ok === true ? got.value.at.slice(0, 10) : got?.error.code;
    };
    const times = [await read({ senton, actualend: at }), await read({ actualend: at }), await read({})];
    expect(times).toEqual(['2026-01-01', '2026-03-02', '2026-06-01']);
  });
});
