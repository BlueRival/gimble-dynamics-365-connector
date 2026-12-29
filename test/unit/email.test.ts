import { RemoteId } from '@gimble/core';
import { describe, expect, it } from 'vitest';
import { emails } from '../../src/email.js';
import { callContext, fakeHttp } from './http.js';

const id = RemoteId.parse('00000000-0000-4000-8000-000000000090');
const read = async (description: string | null) => {
  const { http } = fakeHttp([{ activityid: id, createdon: '2026-01-05T10:00:00Z', description }]);
  const got = await emails.get?.(callContext(http), id, {});
  return got?.ok === true ? [got.value.body, got.value.bodyHtml] : got;
};

describe('the text of an email', () => {
  it('is that of its HTML, which is given too', async () => {
    const html = '<p>Hello&nbsp;Bo,</p><p>here it is</p>';
    expect(await read(html)).toEqual([expect.stringMatching(/^Hello\sBo,\n+here it is$/), html]);
  });

  it('is absent in an email without one', async () => {
    expect(await read(null)).toEqual([undefined, undefined]);
  });
});
