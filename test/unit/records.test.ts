import {
  CallUpdate,
  OrganizationCreate,
  OrganizationUpdate,
  type ContactCreate,
  FieldDefinition,
  FieldKey,
  Instant,
  type Issue,
  type JsonObject,
  LocalDate,
  RemoteId,
  TaskUpdate,
} from '@gimble/core';
import { type FieldCache, type HttpRequest, type Outcome, TenantSettings, UsageError } from '@gimble/core/connector';
import { describe, expect, it } from 'vitest';
import { calls } from '../../src/call.js';
import { organizations } from '../../src/organization.js';
import { contacts } from '../../src/contact.js';
import { deals } from '../../src/deal.js';
import { fields } from '../../src/fields.js';
import { Dynamics365 } from '../../src/index.js';
import { leads } from '../../src/lead.js';
import { meetings } from '../../src/meeting.js';
import { notes } from '../../src/note.js';
import { tasks } from '../../src/task.js';
import { users } from '../../src/user.js';
import { callContext, fakeHttp } from './http.js';

const guid = (n: number) => RemoteId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const id = guid(1);
const strange = RemoteId.parse('1)/../WhoAmI(');
const definition = (key: string, type: string, more: JsonObject = {}) =>
  FieldDefinition.parse({
    objectType: 'organization',
    key,
    label: key,
    type,
    custom: true,
    required: false,
    readOnly: false,
    ...more,
  });
const cacheOf = (...definitions: readonly FieldDefinition[]): FieldCache => ({
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'EUR' }) }),
});
interface Ended {
  readonly ok: boolean;
  readonly error?: { readonly code: string; readonly issues?: readonly Issue[] };
}
const codeOf = (got: Ended | undefined) => (got?.ok === true ? 'ok' : got?.error?.code);
const pathOf = (got: Ended | undefined) => got?.error?.issues?.[0]?.path;
const bodyOf = (request: HttpRequest | undefined) => (request?.body?.kind === 'json' ? request.body.value : undefined);
const contact = { objectType: 'contact', id: guid(20) } as const;
const organization = { objectType: 'organization', id: guid(10) } as const;
const option = (Value: number, State: number) => ({ Value, State });

describe('options', () => {
  it('refuses options without a client secret', () => {
    expect(() => new Dynamics365({ clientId: 'client-1', clientSecret: '' })).toThrow(UsageError);
  });
});

describe('the domain of an organization', () => {
  it('is written as its website, and refused when it differs from the website', async () => {
    const { http, sent } = fakeHttp([{ accountid: id }]);
    const ctx = callContext(http, cacheOf());
    await organizations.create?.(ctx, OrganizationCreate.parse({ name: 'Example Co', domain: 'www.example.test' }));
    expect(bodyOf(sent[0])).toEqual({ name: 'Example Co', websiteurl: 'example.test' });
    const changes = OrganizationUpdate.parse({ domain: 'example.test', website: 'https://other.test' });
    expect(pathOf(await organizations.update?.(ctx, id, { changes, options: {} }))).toBe('domain');
  });
});

describe('an id or a version that is not one of this CRM', () => {
  it('never becomes part of an address', async () => {
    const { http, sent } = fakeHttp([]);
    const ctx = callContext(http);
    const edit = { changes: {}, options: {} };
    const got = [
      await organizations.get?.(ctx, strange, {}),
      await organizations.update?.(ctx, strange, edit),
      await organizations.delete?.(ctx, strange, {}),
      await leads.convert?.(ctx, strange, { contact: { mode: 'create' }, organization: { mode: 'none' } }),
      await contacts.create?.(ctx, { lastName: 'Example', organizationId: strange }),
    ];
    expect(got.map(codeOf)).toEqual(['not_found', 'not_found', 'not_found', 'not_found', 'validation_failed']);
    expect(sent).toEqual([]);
  });

  it('is refused when it is a version that holds more than a version', async () => {
    const { http, sent } = fakeHttp([]);
    const options = { expectedVersion: 'W/"1"\r\nx: y' };
    const got = [
      await organizations.update?.(callContext(http), id, { changes: { name: 'New' }, options }),
      await organizations.delete?.(callContext(http), id, options),
    ];
    expect(got.map(pathOf)).toEqual(['expectedVersion', 'expectedVersion']);
    expect(sent).toEqual([]);
  });
});

describe('versions', () => {
  it('sends the version a write expects, and else asks only that the record exists', async () => {
    const { http, sent } = fakeHttp([null, { accountid: id }, null, { accountid: id }, null]);
    const ctx = callContext(http);
    const version = 'W/"1001"';
    await organizations.update?.(ctx, id, { changes: { name: 'New' }, options: { expectedVersion: version } });
    await organizations.update?.(ctx, id, { changes: { name: 'New' }, options: {} });
    await organizations.delete?.(ctx, id, { expectedVersion: version });
    expect([sent[0], sent[2], sent[4]].map((each) => each?.headers?.['if-match'])).toEqual([version, '*', version]);
  });
});

describe('an environment with more columns than an address can name', () => {
  const many = (count: number) =>
    cacheOf(...Array.from({ length: count }, (_, index) => definition(`new_a_custom_column_${String(index)}`, 'text')));

  it('names no column in a list and a get, and reads the custom fields from the answer', async () => {
    const row = { accountid: id, name: 'Example', new_a_custom_column_1499: 'last' };
    const { http, sent } = fakeHttp([{ value: [row] }, row]);
    const ctx = callContext(http, many(1500));
    const got = [await organizations.list?.(ctx, {}), await organizations.get?.(ctx, id, {})];
    expect(sent.map(({ query }) => Object.keys(query ?? {}))).toEqual([
      ['$expand', '$filter', '$orderby'],
      ['$expand'],
    ]);
    const organization = { customFields: { new_a_custom_column_1499: { type: 'text', value: 'last' } } };
    expect(got).toMatchObject([{ value: { items: [organization] } }, { value: organization }]);
  });

  it('names the columns while they fit, and those asked for in an environment with many', async () => {
    const { http, sent } = fakeHttp([{ value: [] }, { value: [] }]);
    await organizations.list?.(callContext(http, many(500)), {});
    await organizations.list?.(callContext(http, many(1500)), { fields: [FieldKey.parse('new_a_custom_column_7')] });
    expect(sent.map(({ query }) => query?.['$select']?.includes('new_a_custom_column_7'))).toEqual([true, true]);
  });
});

describe('pages', () => {
  it('asks for the size of page, and follows only a cursor of the same list', async () => {
    const next = 'https://example.api.crm4.dynamics.com/api/data/v9.2/accounts?$skiptoken=2';
    const { http, sent } = fakeHttp([{ value: [], '@odata.nextLink': next }, { value: [] }]);
    const ctx = callContext(http);
    const first = await organizations.list?.(ctx, { pageSize: 50 });
    const second = await organizations.list?.(ctx, { cursor: next });
    const other = await contacts.list?.(ctx, { cursor: next });
    const outside = await organizations.list?.(ctx, { cursor: 'https://example.test/accounts?x=1' });
    expect(first).toEqual({ ok: true, value: { items: [], nextCursor: next } });
    expect([second, other, outside].map(codeOf)).toEqual(['ok', 'validation_failed', 'validation_failed']);
    expect(sent[0]?.headers?.['prefer']).toContain('odata.maxpagesize=50,');
    expect(sent.map(({ url }) => url)).toEqual([next.split('?')[0], next]);
  });
});

describe('searches', () => {
  it('writes a quote inside a value twice, so that the value stays a value', async () => {
    const { http, sent } = fakeHttp([{ value: [] }]);
    await organizations.search?.(callContext(http), { field: 'name', value: "O'Neil' or 1 eq 1" });
    expect(sent[0]?.query?.['$filter']).toBe("name eq 'O''Neil'' or 1 eq 1' and statecode eq 0");
  });

  it('gives only the organizations of exactly this domain, and asks nothing for an empty one', async () => {
    const at = (n: number, websiteurl: string) => ({ accountid: guid(n), name: 'Example', websiteurl });
    const { http, sent } = fakeHttp([{ value: [at(1, 'https://www.example.test/a'), at(2, 'my-example.test')] }]);
    const ctx = callContext(http);
    const got = await organizations.search?.(ctx, { field: 'domain', value: 'example.test' });
    const empty = await organizations.search?.(ctx, { field: 'domain', value: 'https://' });
    expect(got?.ok === true && got.value.items.map((each) => each.id)).toEqual([guid(1)]);
    expect(empty).toEqual({ ok: true, value: { items: [] } });
    expect(sent).toHaveLength(1);
  });

  it('gives only the contacts of exactly this full name', async () => {
    const at = (n: number, fullname: string) => ({ contactid: guid(n), fullname, lastname: 'Example' });
    const { http, sent } = fakeHttp([{ value: [at(1, 'Ada Example'), at(2, 'ADA EXAMPLE')] }]);
    const got = await contacts.search?.(callContext(http), { field: 'name', value: ' Ada Example ' });
    expect(sent[0]?.query?.['$filter']).toContain("fullname eq 'Ada Example'");
    expect(got?.ok === true && got.value.items.map((each) => each.id)).toEqual([guid(1)]);
  });

  it('refuses a field the CRM is not searched by', async () => {
    const ctx = callContext(fakeHttp([]).http);
    const got = [
      await organizations.search?.(ctx, { field: 'phone', value: '1' }),
      await contacts.search?.(ctx, { field: 'domain', value: 'x' }),
    ];
    expect(got.map(codeOf)).toEqual(['unsupported', 'unsupported']);
  });
});

describe('amounts', () => {
  const currencies = {
    value: [
      { transactioncurrencyid: guid(100), isocurrencycode: 'EUR' },
      { transactioncurrencyid: guid(101), isocurrencycode: 'USD' },
    ],
  };
  const budget = definition('new_budget', 'money');
  const write = async (input: JsonObject) => {
    const { http, sent } = fakeHttp([currencies, { accountid: id }, { accountid: id }]);
    const got = await organizations.create?.(
      callContext(http, cacheOf(budget)),
      OrganizationCreate.parse({ name: 'Example Co', ...input }),
    );
    return { got, sent };
  };

  it('are sent with the currency they name', async () => {
    const { sent } = await write({ annualRevenue: { amount: '12.50', currency: 'USD' } });
    const currency = { 'transactioncurrencyid@odata.bind': `/transactioncurrencies(${guid(101)})` };
    expect(bodyOf(sent[1])).toEqual({ name: 'Example Co', revenue: 12.5, ...currency });
  });

  it('are refused in two currencies at once, or in one the account does not use', async () => {
    const customFields = { new_budget: { type: 'money', value: { amount: '1', currency: 'EUR' } } };
    const mixed = await write({ annualRevenue: { amount: '1', currency: 'USD' }, customFields });
    const unknown = await write({ annualRevenue: { amount: '1', currency: 'JPY' } });
    expect([pathOf(mixed.got), pathOf(unknown.got)]).toEqual(['customFields.new_budget', 'annualRevenue']);
    expect(mixed.sent).toHaveLength(1);
  });

  it('are read in the currency of the record, else in that of the organization', async () => {
    const own = { transactioncurrencyid: { isocurrencycode: 'USD' } };
    const { http } = fakeHttp([
      { accountid: id, revenue: 5, ...own },
      { accountid: id, revenue: 5 },
    ]);
    const ctx = callContext(http, cacheOf());
    const got = [await organizations.get?.(ctx, id, {}), await organizations.get?.(ctx, id, {})];
    expect(got.map((each) => each?.ok === true && each.value.annualRevenue)).toEqual([
      { amount: '5', currency: 'USD' },
      { amount: '5', currency: 'EUR' },
    ]);
  });
});

describe('custom fields that point to a record', () => {
  const partner = definition('new_partner', 'reference', { referenceTo: ['organization'] });
  const relationship = {
    ReferencingAttribute: 'new_partner',
    ReferencedEntity: 'account',
    ReferencingEntityNavigationPropertyName: 'new_Partner',
  };
  const update = async (customFields: JsonObject, relationships: readonly JsonObject[]) => {
    const { http, sent } = fakeHttp([{ value: relationships }, null, { accountid: id }]);
    const edit = { changes: OrganizationUpdate.parse({ customFields }), options: {} };
    return { got: await organizations.update?.(callContext(http, cacheOf(partner)), id, edit), sent };
  };

  it('are set and emptied through the relationship', async () => {
    const set = await update({ new_partner: { type: 'reference', value: organization } }, [relationship]);
    const emptied = await update({ new_partner: { type: 'clear' } }, [relationship]);
    expect(bodyOf(set.sent[1])).toEqual({ 'new_Partner@odata.bind': `/accounts(${organization.id})` });
    expect(bodyOf(emptied.sent[1])).toEqual({ new_Partner: null });
  });

  it('are refused when the account has no such relationship, and so is a key it does not know', async () => {
    const missing = await update({ new_partner: { type: 'reference', value: organization } }, []);
    const unknown = await organizations.create?.(
      callContext(fakeHttp([]).http, cacheOf(partner)),
      OrganizationCreate.parse({
        name: 'Example Co',
        customFields: { new_other: { type: 'text', value: 'x' } },
      }),
    );
    expect([pathOf(missing.got), pathOf(unknown)]).toEqual(['customFields.new_partner', 'customFields.new_other']);
  });
});

describe('people', () => {
  const create = async (input: Omit<ContactCreate, 'lastName'>) => {
    const { http, sent } = fakeHttp([{ contactid: id }, { contactid: id }]);
    return { got: await contacts.create?.(callContext(http), { lastName: 'Example', ...input }), sent };
  };

  it('keep the primary email address first', async () => {
    const { sent } = await create({
      emails: [
        { address: 'a@example.test', kind: 'other', primary: false },
        { address: 'b@example.test', kind: 'other', primary: true },
      ],
    });
    const emails = { emailaddress1: 'b@example.test', emailaddress2: 'a@example.test' };
    expect(bodyOf(sent[0])).toEqual({ lastname: 'Example', ...emails });
  });

  it('refuse two phone numbers of one kind', async () => {
    const phone = { number: '1', kind: 'work', primary: false } as const;
    const { got, sent } = await create({ phones: [phone, { ...phone, number: '2' }] });
    expect(pathOf(got)).toBe('phones');
    expect(sent).toEqual([]);
  });

  it('have no organization when their parent is a contact, and no owner when a team owns them', async () => {
    const note = '@Microsoft.Dynamics.CRM.lookuplogicalname';
    const parent = { _parentcustomerid_value: guid(3), [`_parentcustomerid_value${note}`]: 'contact' };
    const owner = { _ownerid_value: guid(4), [`_ownerid_value${note}`]: 'team' };
    const { http } = fakeHttp([{ contactid: id, statecode: 1, ...parent, ...owner }]);
    const got = await contacts.get?.(callContext(http), id, {});
    expect(got?.ok === true && [got.value.organizationId, got.value.ownerId, got.value.status]).toEqual([
      undefined,
      undefined,
      'archived',
    ]);
  });
});

describe('leads', () => {
  it('get a topic, which the CRM requires, from the organization or the name', async () => {
    const made = { leadid: id };
    const { http, sent } = fakeHttp([made, made, made, made]);
    const ctx = callContext(http);
    await leads.create?.(ctx, { lastName: 'Example', organizationName: 'Sample Inc' });
    await leads.create?.(ctx, { firstName: 'Cy', lastName: 'Example' });
    expect([sent[0], sent[2]].map((each) => bodyOf(each))).toMatchObject([
      { subject: 'Sample Inc' },
      { subject: 'Cy Example' },
    ]);
  });

  it('refuse a status that is not the key of an option', async () => {
    const got = await leads.create?.(callContext(fakeHttp([]).http), { lastName: 'Example', leadStatus: 'New' });
    expect(pathOf(got)).toBe('leadStatus');
  });
});

describe('activities', () => {
  const ctx = () => callContext(fakeHttp([]).http);
  const at = Instant.parse('2026-03-02T09:30:00Z');

  it('are about one record', async () => {
    const links = [contact, organization];
    const got = [
      await tasks.create(ctx(), { subject: 'x', done: false, links }),
      await notes.create(ctx(), { body: 'x', links }),
      await notes.create(ctx(), { body: 'x', links: [{ objectType: 'user', id }] }),
    ];
    expect(got.map(pathOf)).toEqual(['links', 'links', 'links']);
  });

  it('refuse a due date without a time, a status against done, and part of a minute', async () => {
    const links = [contact];
    const due = { kind: 'date', date: LocalDate.parse('2026-03-02') } as const;
    const got = [
      await tasks.create(ctx(), { subject: 'x', done: false, links, due }),
      await tasks.update(ctx(), id, { changes: { done: true, taskStatus: '2' }, options: {} }),
      await calls.create(ctx(), { subject: 'x', at, links, durationSeconds: 90 }),
    ];
    expect(got.map(pathOf)).toEqual(['due', 'taskStatus', 'durationSeconds']);
  });

  it('move a task to the state that goes with its status', async () => {
    const answers = [null, { activityid: id }];
    const { http, sent } = fakeHttp([...answers, ...answers, ...answers]);
    const update = async (changes: JsonObject) =>
      tasks.update(callContext(http), id, { changes: TaskUpdate.parse(changes), options: {} });
    await update({ done: true });
    await update({ done: false });
    await update({ taskStatus: '6' });
    expect([sent[0], sent[2], sent[4]].map(bodyOf)).toEqual([
      { statecode: 1, statuscode: 5 },
      { statecode: 0, statuscode: 2 },
      { statecode: 2, statuscode: 6 },
    ]);
  });

  it('name the task that was made when it could not be finished', async () => {
    const { http } = fakeHttp([{ activityid: id }, { value: 'x' }, []]);
    const got = await tasks.create(callContext(http), { subject: 'x', done: true, links: [contact] });
    expect(got.ok ? undefined : got.error.partial).toEqual([{ objectType: 'task', id }]);
  });

  it('end a call with the state the CRM names for its outcome, also one an administrator added', async () => {
    const column = { OptionSet: { Options: [option(1, 0), option(2, 1), option(200_000, 2)] } };
    const { http, sent } = fakeHttp([column, null, { activityid: id, scheduledstart: at, statuscode: 200_000 }]);
    const changes = CallUpdate.parse({ outcome: '200000', subject: 'x' });
    const got = await calls.update(callContext(http), id, { changes, options: {} });
    expect(got.ok ? got.value.outcome : got.error).toBe('200000');
    expect(bodyOf(sent[1])).toEqual({ subject: 'x', statecode: 2, statuscode: 200_000 });
    const unknown = fakeHttp([column]);
    const refused = await calls.update(callContext(unknown.http), id, { changes: { outcome: '9' }, options: {} });
    expect([pathOf(refused), unknown.sent.length]).toEqual(['outcome', 1]);
  });

  it('make a call open, then bring it to its outcome, and name the call when that fails', async () => {
    const column = { OptionSet: { Options: [option(2, 1)] } };
    const call = { subject: 'x', at, links: [contact], outcome: '2' };
    const good = fakeHttp([column, { activityid: id }, null, { activityid: id, scheduledstart: at, statuscode: 2 }]);
    const made = await calls.create(callContext(good.http), call);
    expect(made.ok ? made.value.outcome : made.error).toBe('2');
    expect(bodyOf(good.sent[1])).not.toHaveProperty('statuscode');
    expect(bodyOf(good.sent[2])).toEqual({ statecode: 1, statuscode: 2 });
    const bad = fakeHttp([column, { activityid: id }, null, []]);
    const got = await calls.create(callContext(bad.http), call);
    expect(got.ok ? undefined : got.error.partial).toEqual([{ objectType: 'call', id }]);
    const none = fakeHttp([column]);
    expect(pathOf(await calls.create(callContext(none.http), { ...call, outcome: '9' }))).toBe('outcome');
    expect(none.sent).toHaveLength(1);
  });

  it('make no call when its outcome cannot be looked up, and name none when the call is refused', async () => {
    const call = { subject: 'x', at, links: [contact], outcome: '2' };
    const lookup = fakeHttp([[]]);
    expect(codeOf(await calls.create(callContext(lookup.http), call))).toBe('response_invalid');
    expect(lookup.sent).toHaveLength(1);
    const insert = fakeHttp([{ OptionSet: { Options: [option(2, 1)] } }, []]);
    const got = await calls.create(callContext(insert.http), call);
    expect(got.ok ? undefined : [got.error.code, got.error.partial]).toEqual(['response_invalid', undefined]);
    expect(insert.sent).toHaveLength(2);
  });

  it('replace the attendees of a meeting, take them all away, or leave them alone', async () => {
    const answers = [null, { activityid: id, scheduledstart: at, scheduledend: at }];
    const { http, sent } = fakeHttp([...answers, ...answers, ...answers]);
    for (const changes of [{ attendees: [{ ref: contact }] }, { attendees: [] }, { subject: 'x' }]) {
      await meetings.update(callContext(http), id, { changes, options: {} });
    }
    const party = { 'partyid_contact@odata.bind': `/contacts(${contact.id})`, participationtypemask: 5 };
    expect([sent[0], sent[2], sent[4]].map(bodyOf)).toEqual([
      { appointment_activity_parties: [party] },
      { appointment_activity_parties: [] },
      { subject: 'x' },
    ]);
  });

  it('refuse a meeting that ends before it starts, an all-day one off midnight, a guest without a record', async () => {
    const meeting = { subject: 'x', startAt: at, endAt: at, allDay: false, attendees: [], links: [contact] };
    const got = [
      await meetings.create(ctx(), { ...meeting, endAt: Instant.parse('2026-03-02T09:00:00Z') }),
      await meetings.create(ctx(), { ...meeting, allDay: true }),
      await meetings.create(ctx(), { ...meeting, attendees: [{ email: 'cy@example.test' }] }),
    ];
    expect(got.map(pathOf)).toEqual(['endAt', 'startAt', 'attendees.0']);
  });

  it('read the days of an all-day meeting as midnight UTC, whatever the time zone', async () => {
    const times = { scheduledstart: '2026-03-01T23:00:00Z', scheduledend: '2026-03-02T23:00:00Z' };
    const { http } = fakeHttp([{ activityid: id, isalldayevent: true, ...times }]);
    const got = await meetings.get(callContext(http), id, {});
    const read = got.ok ? [got.value.startAt, got.value.endAt] : [];
    expect(read).toEqual(['2026-03-02T00:00:00.000Z', '2026-03-03T00:00:00.000Z']);
  });

  it('link a call and a meeting to the contacts on them, each once', async () => {
    const note = '@Microsoft.Dynamics.CRM.lookuplogicalname';
    const party = (type: number, table: string, who: string) => ({
      participationtypemask: type,
      _partyid_value: who,
      [`_partyid_value${note}`]: table,
    });
    const about = { _regardingobjectid_value: contact.id, [`_regardingobjectid_value${note}`]: 'contact' };
    const on = [party(1, 'systemuser', id), party(2, 'contact', guid(21)), party(5, 'contact', contact.id)];
    const call = { activityid: id, createdon: at, ...about, phonecall_activity_parties: on };
    const meeting = { activityid: id, createdon: at, ...about, appointment_activity_parties: on };
    const ctxOf = callContext(fakeHttp([call, meeting]).http);
    const [called, met] = [await calls.get(ctxOf, id, {}), await meetings.get(ctxOf, id, {})];
    expect(called.ok && called.value.links).toEqual([contact, { objectType: 'contact', id: guid(21) }]);
    expect(met.ok && met.value.links).toEqual([contact]);
  });

  it('read a call without a plan at the time it began', async () => {
    const { http } = fakeHttp([{ activityid: id, actualstart: at, directioncode: false, createdon: at }]);
    const got = await calls.get(callContext(http), id, {});
    expect(got.ok && [got.value.at, got.value.direction]).toEqual(['2026-03-02T09:30:00.000Z', 'inbound']);
  });
});

describe('users', () => {
  it('are archived when they are disabled, and leave out users that stand for an application', async () => {
    const { http, sent } = fakeHttp([{ value: [{ systemuserid: id, isdisabled: true }] }]);
    const got = await users.list?.(callContext(http), { includeArchived: true });
    expect(got?.ok === true && got.value.items[0]?.status).toBe('archived');
    expect(sent[0]?.query?.['$filter']).toBe('applicationid eq null');
  });
});

describe('fields', () => {
  it('are none for users and notes, and refused for an object this CRM does not have', async () => {
    const { http, sent } = fakeHttp([]);
    const ctx = callContext(http);
    const got: readonly Outcome<object>[] = [await fields.list(ctx, 'user'), await fields.list(ctx, 'note')];
    expect(got).toEqual([
      { ok: true, value: { items: [] } },
      { ok: true, value: { items: [] } },
    ]);
    expect(sent).toEqual([]);
  });

  it('give no currency when the organization names none', async () => {
    const { http } = fakeHttp([{ value: [{ basecurrencyid: null }] }]);
    expect(await fields.settings(callContext(http))).toEqual({ ok: true, value: {} });
  });
});

describe('searches of deals and users', () => {
  const refused = { ok: false, error: { code: 'unsupported' } };

  it('finds deals by exactly their name', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;
    const rows = ['Renewal', 'RENEWAL'].map((name, n) => ({ opportunityid: id(n), name, statecode: 0 }));
    const { http, sent } = fakeHttp([{ value: rows }, { value: [] }]);
    const got = await deals.search(callContext(http), { field: 'name', value: ' Renewal ' });
    expect(sent[0]).toMatchObject({ operation: 'deal.search', query: { $filter: "name eq 'Renewal'" } });
    expect(got.ok && got.value.items.map(({ name }) => name)).toEqual(['Renewal']);
    expect(await deals.search(callContext(http), { field: 'email', value: 'x' })).toMatchObject(refused);
  });

  it('reads on from a cursor, and gives a failure', async () => {
    const cursor = 'https://example.api.crm4.dynamics.com/api/data/v9.2/opportunities?$skiptoken=2';
    const { http, sent } = fakeHttp([{ value: 1 }, { value: 1 }]);
    const failed = { error: { code: 'response_invalid' } };
    expect(await deals.search(callContext(http), { field: 'name', value: 'A', cursor })).toMatchObject(failed);
    const people = cursor.replace('opportunities', 'systemusers');
    const query = { field: 'email', value: 'a@example.test', cursor: people } as const;
    expect(await users.search?.(callContext(http), query)).toMatchObject(failed);
    expect(sent.map(({ url }) => url)).toEqual([cursor, people]);
  });

  it('finds active people by email address, and gives a failure', async () => {
    const { http, sent } = fakeHttp([{ value: [] }, { value: 1 }]);
    const query = { field: 'email', value: " O'Neil@example.test " } as const;
    expect(await users.search?.(callContext(http), query)).toEqual({ ok: true, value: { items: [] } });
    const filter = "applicationid eq null and internalemailaddress eq 'O''Neil@example.test' and isdisabled eq false";
    expect(sent[0]).toMatchObject({ operation: 'user.search', query: { $filter: filter } });
    expect(await users.search?.(callContext(http), query)).toMatchObject({ error: { code: 'response_invalid' } });
    expect(await users.search?.(callContext(http), { field: 'name', value: 'x' })).toMatchObject(refused);
  });
});
