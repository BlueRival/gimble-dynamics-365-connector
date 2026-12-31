import { DealCreate, DealUpdate, FieldDefinition, type JsonObject, LeadConvert, RemoteId } from '@gimble/core';
import { type FieldCache, TenantSettings } from '@gimble/core/connector';
import { describe, expect, it } from 'vitest';
import { deals } from '../../src/deal.js';
import { convertLead } from '../../src/lead-convert.js';
import { pipelines } from '../../src/pipeline.js';
import { callContext, fakeHttp } from './http.js';

const guid = (n: number) => RemoteId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const [deal, first, second, develop, propose, close, other, instance] = [
  guid(40),
  guid(200),
  guid(300),
  guid(201),
  guid(202),
  guid(203),
  guid(301),
  guid(210),
];
const flow = (workflowid: string, uniquename: string, more: JsonObject = {}) => ({
  workflowid,
  uniquename,
  name: uniquename,
  statecode: 1,
  processorder: 2,
  primaryentity: 'opportunity',
  ...more,
});
const stage = (processstageid: string, _processid_value: string, stagecategory: number) => ({
  processstageid,
  _processid_value,
  stagecategory,
  stagename: `Stage ${String(stagecategory)}`,
});
const flows = { value: [flow(first, 'opportunitysalesprocess'), flow(second, 'new_flow', { processorder: 1 })] };
const stages = {
  value: [stage(close, first, 3), stage(develop, first, 1), stage(propose, first, 2), stage(other, second, 1)],
};
const table = (LogicalName: string) => ({
  LogicalName,
  EntitySetName: `${LogicalName}es`,
  PrimaryIdAttribute: 'businessprocessflowinstanceid',
});
const tables = { value: [table('opportunitysalesprocess'), table('new_flow')] };
const none = { value: [] };
const at = (stageId: string, more: JsonObject = {}) => ({
  businessprocessflowinstanceid: instance,
  _opportunityid_value: deal,
  _activestageid_value: stageId,
  statecode: 0,
  modifiedon: '2026-02-01T00:00:00Z',
  ...more,
});
const path = { value: [develop, propose, close].map((processstageid) => ({ processstageid })) };
const open = { statecode: 0 };
const row = { opportunityid: deal, name: 'First order', statecode: 0 };
const refused = { value: 'not an answer' };

const update = async (changes: JsonObject, answers: readonly (object | null)[]) => {
  const { http, sent } = fakeHttp(answers);
  return {
    got: await deals.update(callContext(http), deal, { changes: DealUpdate.parse(changes), options: {} }),
    sent,
  };
};
const patches = (sent: Awaited<ReturnType<typeof update>>['sent']) =>
  sent.flatMap(({ method, url, body }) =>
    method === 'GET' || body?.kind !== 'json' ? [] : [[url.split('/v9.2/')[1], body.value]],
  );

describe('pipelines', () => {
  it('are the flows, with their stages in order, an end for won and lost, and one for deals in no flow', async () => {
    const got = await pipelines.list?.(callContext(fakeHttp([flows, stages]).http), {});
    const shown = got?.ok === true ? got.value.items : [];
    expect(shown.map(({ id, isDefault }) => [id, isDefault])).toEqual([
      [first, false],
      [second, true],
      ['default', false],
    ]);
    expect(shown[0]?.stages.map(({ id, outcome }) => [id, outcome])).toEqual([
      [develop, 'open'],
      [propose, 'open'],
      [close, 'open'],
      [`won:${first}`, 'won'],
      [`lost:${first}`, 'lost'],
    ]);
  });

  it('leave out a flow that never reaches a deal, and hide one that is not in use', async () => {
    const value = [flow(first, 'a', { statecode: 0 }), flow(guid(400), 'b', { primaryentity: 'lead' })];
    const answers = [{ value }, stages, { value }, stages];
    const ctx = callContext(fakeHttp(answers).http);
    const [active, every] = [await pipelines.list?.(ctx, {}), await pipelines.list?.(ctx, { includeArchived: true })];
    const ids = [active, every].map((got) => (got?.ok === true ? got.value.items.map(({ id }) => id) : []));
    expect(ids).toEqual([['default'], [first, 'default']]);
  });

  it('are found by id', async () => {
    const ctx = callContext(fakeHttp([none, none]).http);
    const [found, missing] = [
      await pipelines.get?.(ctx, RemoteId.parse('default'), {}),
      await pipelines.get?.(ctx, first, {}),
    ];
    expect([found?.ok, missing?.ok]).toEqual([true, false]);
  });
});

describe('the stage of a deal', () => {
  const read = async (...answers: readonly object[]) => {
    const { http } = fakeHttp(answers);
    const got = await deals.get(callContext(http), deal, {});
    return got.ok ? [got.value.pipelineId, got.value.stageId, got.value.outcome] : got.error.code;
  };

  it('is that of the flow still running, then of the one changed last', async () => {
    const custom = { ...at(other, { modifiedon: '2026-03-01T00:00:00Z' }), _bpf_opportunityid_value: deal };
    const rows = [{ value: [at(develop)] }, { value: [custom] }];
    expect(await read(row, flows, stages, tables, ...rows)).toEqual([second, other, 'open']);
    const finished = [{ value: [at(develop)] }, { value: [{ ...custom, statecode: 1 }] }];
    expect(await read(row, flows, stages, tables, ...finished)).toEqual([first, develop, 'open']);
  });

  it('is in the pipeline of deals in no flow when it is in none, or at a stage of a lead', async () => {
    expect(await read(row, none)).toEqual(['default', 'open', 'open']);
    const atLead = { value: [at(guid(999))] };
    expect(await read(row, flows, stages, tables, atLead, none)).toEqual(['default', 'open', 'open']);
  });

  it('is the end of its pipeline when the deal is won or lost', async () => {
    const rows = [flows, stages, tables, { value: [at(close)] }, none, none];
    expect(await read({ ...row, statecode: 1 }, ...rows)).toEqual([first, `won:${first}`, 'won']);
    expect(await read({ ...row, statecode: 2 }, none, none)).toEqual(['default', 'lost:default', 'lost']);
  });
});

describe('moving a deal', () => {
  const target = `opportunitysalesprocesses(${instance})`;

  it('goes through each stage on the way, forward and back', async () => {
    const answers = (from: string) => [flows, stages, open, tables, { value: [at(from)] }, path, null, null, row, none];
    const forward = await update({ stageId: close }, answers(develop));
    const back = await update({ stageId: develop }, answers(close));
    const step = (id: string, traversedpath: string) => [
      target,
      { 'activestageid@odata.bind': `/processstages(${id})`, traversedpath },
    ];
    expect(patches(forward.sent)).toEqual([
      step(propose, [develop, propose].join(',')),
      step(close, [develop, propose, close].join(',')),
    ]);
    expect(patches(back.sent)).toEqual([step(propose, [develop, propose].join(',')), step(develop, develop)]);
  });

  it('enters a flow the deal is not in yet at its first stage', async () => {
    const answers = [flows, stages, open, tables, none, at(other), row, none];
    const { got, sent } = await update({ pipelineId: second, stageId: other }, answers);
    expect(got.ok).toBe(true);
    expect(patches(sent)).toEqual([
      [
        'new_flowes',
        {
          'bpf_opportunityid@odata.bind': `/opportunities(${deal})`,
          'activestageid@odata.bind': `/processstages(${other})`,
        },
      ],
    ]);
  });

  it('enters a flow at its first stage, in whatever order the CRM lists the stages', async () => {
    const { sent } = await update({ stageId: develop }, [flows, stages, open, tables, none, at(develop), row, none]);
    const entered = patches(sent).map(([, body]) => body);
    expect(entered).toEqual([
      {
        'opportunityid@odata.bind': `/opportunities(${deal})`,
        'activestageid@odata.bind': `/processstages(${develop})`,
      },
    ]);
  });

  it('refuses a flow that starts with a lead, unless the deal came through it from its lead', async () => {
    const leadFlow = { value: [flow(first, 'leadtoopportunitysalesprocess', { primaryentity: 'lead' })] };
    const leadTable = { value: [table('leadtoopportunitysalesprocess')] };
    const made: JsonObject[] = [{ pipelineId: first }, { stageId: propose }, { stageId: `won:${first}` }];
    for (const place of made) {
      const { http, sent } = fakeHttp([leadFlow, stages]);
      const got = await deals.create(callContext(http), DealCreate.parse({ name: 'First order', ...place }));
      expect(got.ok ? undefined : got.error.issues?.[0]?.path).toBe('pipelineId');
      expect(patches(sent)).toEqual([]);
    }
    const outside = await update({ stageId: propose }, [leadFlow, stages, open, leadTable, none]);
    expect(outside.got.ok ? undefined : outside.got.error.issues?.[0]?.path).toBe('pipelineId');
    const inside = [leadFlow, stages, open, leadTable, { value: [at(develop)] }, path, null, row, none];
    expect((await update({ stageId: propose }, inside)).got.ok).toBe(true);
  });

  it('wins and loses with the actions of the CRM, and leaves a deal that ended the same way alone', async () => {
    const won = await update({ stageId: `won:${first}` }, [flows, stages, open, null, row, none]);
    const lost = await update({ stageId: 'lost:default' }, [none, open, null, row, none]);
    const again = await update({ stageId: 'won:default' }, [none, { statecode: 1 }, row, none]);
    const closing = (subject: string) => ({ subject, 'opportunityid@odata.bind': `/opportunities(${deal})` });
    expect(patches(won.sent)).toEqual([['WinOpportunity', { Status: 3, OpportunityClose: closing('Won') }]]);
    expect(patches(lost.sent)).toEqual([['LoseOpportunity', { Status: 4, OpportunityClose: closing('Lost') }]]);
    expect([again.got.ok, patches(again.sent)]).toEqual([true, []]);
  });

  it('opens a won or lost deal again once it is at its stage, or to end it the other way', async () => {
    const [won, lost] = [{ statecode: 1 }, { statecode: 2 }];
    const opened = [`opportunities(${deal})`, { statecode: 0, statuscode: 1 }];
    const before = [flows, stages, won, tables, { value: [at(develop)] }, path];
    const moved = await update({ stageId: propose }, [...before, null, null, row, none]);
    const step = {
      'activestageid@odata.bind': `/processstages(${propose})`,
      traversedpath: [develop, propose].join(','),
    };
    expect(patches(moved.sent)).toEqual([[target, step], opened]);
    const there = await update({ stageId: develop }, [
      flows,
      stages,
      lost,
      tables,
      { value: [at(develop)] },
      null,
      row,
    ]);
    expect(patches(there.sent)).toEqual([opened]);
    const outside = await update({ stageId: 'open' }, [none, lost, null, row, none]);
    expect(patches(outside.sent)).toEqual([opened]);
    const other = await update({ stageId: 'lost:default' }, [none, won, null, null, row, none]);
    expect(patches(other.sent).map(([where]) => where)).toEqual([opened[0], 'LoseOpportunity']);
  });

  it('leaves a closed deal closed when it cannot get to the stage', async () => {
    const off = { value: [{ processstageid: develop }] };
    const answers = [flows, stages, { statecode: 1 }, tables, { value: [at(develop)] }, off];
    const { got, sent } = await update({ stageId: propose }, answers);
    expect(got.ok ? undefined : got.error.issues?.[0]?.path).toBe('stageId');
    expect(patches(sent)).toEqual([]);
  });

  it('is refused for a place the account does not have', async () => {
    const stageless = await update({ stageId: guid(999) }, [flows, stages]);
    const strange = await update({ pipelineId: guid(999) }, [flows, stages]);
    const elsewhere = await update({ pipelineId: second, stageId: develop }, [flows, stages]);
    const codes = [stageless, strange, elsewhere].map(({ got }) => (got.ok ? 'ok' : got.error.code));
    expect(codes).toEqual(Array<string>(3).fill('validation_failed'));
  });

  it('names the deal that was made when it could not be placed', async () => {
    const { http } = fakeHttp([flows, stages, { opportunityid: deal }, refused]);
    const got = await deals.create(callContext(http), { name: 'First order', stageId: propose });
    expect(got.ok ? undefined : got.error.partial).toEqual([{ objectType: 'deal', id: deal }]);
  });

  it('starts a new deal in the flow that was asked for, and checks the place before it makes one', async () => {
    const good = fakeHttp([flows, stages, { opportunityid: deal }, refused]);
    await deals.create(callContext(good.http), { name: 'First order', pipelineId: first });
    expect(patches(good.sent)).toEqual([['opportunities', { name: 'First order', processid: first }]]);
    const bad = fakeHttp([flows, stages]);
    await deals.create(callContext(bad.http), { name: 'First order', stageId: guid(999) });
    expect(patches(bad.sent)).toEqual([]);
  });

  it('refuses two contacts and part of a percent', async () => {
    const two = await update({ contactIds: [guid(20), guid(21)] }, []);
    const part = await update({ probability: '12.5' }, []);
    const paths = [two, part].map(({ got }) => (got.ok ? undefined : got.error.issues?.[0]?.path));
    expect(paths).toEqual(['contactIds', 'probability']);
  });

  it('takes the contact away with an empty list', async () => {
    const { sent } = await update({ contactIds: [] }, [null, row, none]);
    expect(patches(sent)).toEqual([[`opportunities(${deal})`, { parentcontactid: null }]]);
  });
});

describe('the pipeline of deals in no flow', () => {
  const target = `opportunitysalesprocesses(${instance})`;

  it('takes a deal out of its flows for the pipeline of deals in none, also a new or a won one', async () => {
    const custom = { ...at(other), _bpf_opportunityid_value: deal };
    const rows = [tables, { value: [at(develop)] }, { value: [custom] }];
    const left = [
      ['DELETE', target],
      ['DELETE', `new_flowes(${instance})`],
    ];
    const deleted = (sent: Awaited<ReturnType<typeof update>>['sent']) =>
      sent.flatMap(({ method, url }) => (method === 'DELETE' ? [[method, url.split('/v9.2/')[1]]] : []));
    const moved = await update({ stageId: 'open' }, [flows, stages, open, ...rows, null, null, row, none]);
    expect([moved.got.ok, deleted(moved.sent)]).toEqual([true, left]);
    const won = await update({ stageId: 'won:default' }, [flows, stages, open, ...rows, null, null, null, row, none]);
    expect(deleted(won.sent)).toEqual(left);
    expect(patches(won.sent).at(-1)?.[0]).toBe('WinOpportunity');
    const { http, sent } = fakeHttp([flows, stages, { opportunityid: deal }, open, ...rows, null, null, row, none]);
    await deals.create(callContext(http), DealCreate.parse({ name: 'First order', pipelineId: 'default' }));
    expect(deleted(sent)).toEqual(left);
  });

  it('deletes nothing when the CRM does not name the row', async () => {
    const nameless = { value: [{ ...at(develop), businessprocessflowinstanceid: null }] };
    const first = await update({ stageId: 'open' }, [flows, stages, open, tables, nameless, none]);
    expect(first.got.ok ? undefined : first.got.error.code).toBe('response_invalid');
    expect(first.sent.some(({ method }) => method === 'DELETE')).toBe(false);
  });

  it('leaves the row of a lead alone when a deal is to be in no flow', async () => {
    const answers = [flows, stages, open, tables, { value: [at(guid(999))] }, none, row, none];
    const { got, sent } = await update({ stageId: 'open' }, answers);
    expect([got.ok, sent.filter(({ method }) => method === 'DELETE')]).toEqual([true, []]);
  });
});

describe('converting a lead', () => {
  const [lead, contact, organization, user] = [guid(30), guid(20), guid(10), guid(1)];
  const convert = async (input: JsonObject, answers: readonly (object | null)[]) => {
    const { http, sent } = fakeHttp(answers);
    const parsed = LeadConvert.parse({ contact: { mode: 'create' }, organization: { mode: 'create' }, ...input });
    return { got: await convertLead(callContext(http), lead, parsed), sent };
  };
  const made = {
    value: [
      { contactid: contact },
      { accountid: organization },
      { opportunityid: deal, accountid: guid(5), contactid: guid(6) },
    ],
  };

  it('gives every record that was made to the owner', async () => {
    const answers = [made, null, null, null];
    const { got, sent } = await convert({ ownerId: user, deal: { name: 'First order' } }, answers);
    expect(got).toEqual({ ok: true, value: { contactId: contact, organizationId: organization, dealId: deal } });
    const owner = { 'ownerid@odata.bind': `/systemusers(${user})` };
    expect(patches(sent).slice(1)).toEqual([
      [`contacts(${contact})`, owner],
      [`accounts(${organization})`, owner],
      [`opportunities(${deal})`, { name: 'First order', ...owner }],
    ]);
  });

  it('names the records that were made when a later step fails', async () => {
    const deals = { deal: { name: 'First order', pipelineId: guid(999) } };
    const { got } = await convert(deals, [made, null, flows, stages]);
    expect(got.ok ? undefined : got.error.partial).toEqual([
      { objectType: 'contact', id: contact },
      { objectType: 'organization', id: organization },
      { objectType: 'deal', id: deal },
    ]);
  });

  it('fails when the CRM names no contact', async () => {
    const { got } = await convert({}, [none]);
    expect(got.ok ? undefined : got.error.code).toBe('response_invalid');
  });
});

describe('the lost reason and the source of a deal', () => {
  const reasons = FieldDefinition.parse({
    objectType: 'deal',
    key: 'statuscode.lost',
    label: 'Status Reason',
    type: 'enum',
    custom: false,
    required: false,
    readOnly: false,
    unifiedField: 'lostReason',
    options: ['4', '5'].map((key, order) => ({ key, label: key, active: true, order })),
  });
  const cache: FieldCache = {
    definitions: async () => ({ ok: true, value: [reasons] }),
    settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
  };
  const change = async (changes: JsonObject, answers: readonly (object | null)[]) => {
    const { http, sent } = fakeHttp(answers);
    const ctx = callContext(http, cache);
    return { got: await deals.update(ctx, deal, { changes: DealUpdate.parse(changes), options: {} }), sent };
  };

  it('are read from the status of a lost deal and from its lead', async () => {
    const lost = { ...row, statecode: 2, statuscode: 5, originatingleadid: { leadid: guid(30), leadsourcecode: 8 } };
    const read = async (held: object) => {
      const { http, sent } = fakeHttp([held, none, none]);
      const got = await deals.get(callContext(http, cache), deal, {});
      return { deal: got.ok ? [got.value.lostReason, got.value.source] : got.error.code, query: sent[0]?.query };
    };
    const { deal: held, query } = await read(lost);
    expect(held).toEqual(['5', '8']);
    expect(query?.['$expand']).toContain('originatingleadid($select=leadsourcecode)');
    expect(query?.['$select']?.toString().split(',')).toContain('statuscode');
    expect(query?.['$select']).not.toContain('.');
    expect((await read({ ...row, statuscode: 1, originatingleadid: null })).deal).toEqual([undefined, undefined]);
  });

  it('is the status a deal is lost with, and can change on a lost deal', async () => {
    const [toLost, lostNow] = [{ stageId: 'lost:default', lostReason: '5' }, { statecode: 2 }];
    const ended = await change(toLost, [none, open, null, row, none]);
    const closing = { subject: 'Lost', 'opportunityid@odata.bind': `/opportunities(${deal})` };
    expect(patches(ended.sent)).toEqual([['LoseOpportunity', { Status: 5, OpportunityClose: closing }]]);
    const again = [`opportunities(${deal})`, { statuscode: 5 }];
    expect(patches((await change(toLost, [none, lostNow, null, row, none])).sent)).toEqual([again]);
    expect(patches((await change({ lostReason: '5' }, [null, row, none])).sent)).toEqual([again]);
  });

  it('is refused with a stage that is not lost, and when it is no reason of the account', async () => {
    for (const changes of [{ stageId: 'open', lostReason: '5' }, { lostReason: '3' }]) {
      const { got, sent } = await change(changes, []);
      expect([got.ok ? undefined : got.error.issues?.[0]?.path, sent.length]).toEqual(['lostReason', 0]);
    }
  });
});

describe('the time a deal was closed', () => {
  const closing = (id: string, createdon: string) => ({ activityid: guid(900), _opportunityid_value: id, createdon });
  const listed = async (rows: readonly object[], ...answers: readonly object[]) => {
    const { http, sent } = fakeHttp([{ value: rows }, none, ...answers]);
    const got = await deals.list(callContext(http), {});
    return { got: got.ok ? got.value.items.map(({ closedAt }) => closedAt) : got.error.code, sent };
  };

  it('is when the vendor recorded the closing, the latest one of a deal closed again', async () => {
    const rows = [
      row,
      { ...row, opportunityid: guid(41), statecode: 1 },
      { ...row, opportunityid: guid(42), statecode: 2 },
    ];
    const closings = [
      closing(guid(42), '2026-04-03T08:00:00Z'),
      closing(guid(42), '2026-04-01T08:00:00Z'),
      closing(guid(41), '2026-04-02T08:00:00Z'),
    ];
    const { got, sent } = await listed(rows, { value: closings });
    expect(got).toEqual([undefined, '2026-04-02T08:00:00.000Z', '2026-04-03T08:00:00.000Z']);
    const { url, query } = sent.at(-1) ?? {};
    expect(url).toContain('/opportunitycloses');
    expect(query?.['$filter']).toContain(`PropertyValues=["${guid(41)}","${guid(42)}"]) and statecode eq 1`);
  });

  it('is absent when the vendor has no closing of the deal, and a refused answer is a failure', async () => {
    const won = [{ ...row, statecode: 1 }];
    expect((await listed(won, none)).got).toEqual([undefined]);
    expect((await listed(won, refused)).got).toBe('response_invalid');
  });

  it('costs an open deal no request', async () => {
    const { got, sent } = await listed([row]);
    expect([got, sent.some(({ url }) => url.includes('opportunitycloses'))]).toEqual([[undefined], false]);
  });
});
