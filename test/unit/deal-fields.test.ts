import { describe, expect, it } from 'vitest';
import { fields } from '../../src/fields.js';
import { callContext, fakeHttp } from './http.js';

describe('the fields', () => {
  it('of a deal list the statuses of lost deals as lost reasons, and the sources of leads as sources', async () => {
    const choice = (Value: number, State?: number) => ({ Value, ...(State === undefined ? {} : { State }) });
    const status = { LogicalName: 'statuscode', AttributeTypeName: { Value: 'StatusType' } };
    const statuses = { ...status, OptionSet: { Options: [choice(2, 0), choice(3, 1), choice(5, 2)] } };
    const nothing = Array.from({ length: 8 }, () => ({ value: [] }));
    const type = { Value: 'PicklistType' };
    const source = { LogicalName: 'leadsourcecode', AttributeTypeName: type, OptionSet: { Options: [choice(8)] } };
    const { http, sent } = fakeHttp([{ value: [status] }, ...nothing, { value: [statuses] }, source]);
    const got = await fields.list(callContext(http), 'deal');
    const shown = got.ok ? got.value.items : [];
    expect(
      shown.map(({ key, unifiedField, readOnly, options }) => [
        key,
        unifiedField,
        readOnly,
        options?.map((o) => o.key),
      ]),
    ).toEqual([
      ['statuscode', undefined, true, ['2', '3', '5']],
      ['statuscode.lost', 'lostReason', false, ['5']],
      ['originatingleadid.leadsourcecode', 'source', true, ['8']],
    ]);
    expect(sent.at(-1)?.url).toContain("LogicalName='lead'");
  });
});
