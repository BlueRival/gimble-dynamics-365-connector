// Leads as unified leads. Written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/lead (subject and lastname are required)
// Seen in a trial environment: a lead can be made with an open status only. A disqualified one can still be changed.
import type { Lead, LeadCreate, LeadUpdate } from '@gimble/core';
import type { CallContext, FeatureOf, LeadHandler, Outcome } from '@gimble/core/connector';
import { common, kept, readOnly, readWrite, required, unreadable } from './features.js';
import { convertLead } from './lead-convert.js';
import { leadOf, leadSent } from './map/lead.js';
import { makeThenEnd } from './making.js';
import type { Stated, View } from './map/record.js';
import { personSearch } from './person-search.js';
import { editOf, recordHandlers } from './records.js';
import { withState } from './status.js';
import { tables } from './tables.js';

/** A write of a lead, with the topic a new one needs. */
type Write = Stated<LeadUpdate> & { readonly topic?: string };

function sent({ topic, ...changes }: Write, view: View, clear: readonly string[]) {
  const body = leadSent(changes, view, clear);
  if (!body.ok || topic === undefined || Object.hasOwn(changes.customFields ?? {}, 'subject')) return body;
  return { ok: true, value: { ...body.value, subject: topic } } as const;
}

const handlers = recordHandlers<Lead, Write>({
  objectType: 'lead',
  read: leadOf,
  sent,
  columns: ['statecode'],
  active: 'statecode ne 2',
});

/** The topic of a new lead, which this CRM requires: its organization, else its name. */
const topicOf = ({ organizationName, firstName, lastName }: LeadCreate) =>
  organizationName ?? [firstName, lastName].filter((part) => part !== undefined).join(' ');

/** Adds to a write the state that goes with the status it names. */
const ending = (ctx: CallContext, operation: string, changes: LeadUpdate) =>
  withState(ctx, operation, { table: tables.lead, field: 'leadStatus', status: changes.leadStatus, changes });

async function create(ctx: CallContext, input: LeadCreate): Promise<Outcome<Lead>> {
  const { leadStatus, ...rest } = input;
  const open = { ...rest, topic: topicOf(input) };
  if (leadStatus === undefined) return handlers.create(ctx, open);
  const after = await ending(ctx, 'lead.create', { leadStatus });
  if (!after.ok) return after;
  if (after.value.state === 0) return handlers.create(ctx, { ...open, leadStatus });
  return makeThenEnd(ctx, { objectType: 'lead', handlers, open, after: after.value });
}

export const leads: LeadHandler = {
  list: handlers.list,
  get: handlers.get,
  create,
  update: async (ctx, id, edit) => {
    const changes = await ending(ctx, 'lead.update', edit.changes);
    return changes.ok ? handlers.update(ctx, id, { ...editOf(edit), changes: changes.value }) : changes;
  },
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
  search: personSearch('lead', handlers),
  convert: convertLead,
};

export const leadFeatures: FeatureOf<'lead'> = {
  ...common,
  searchFields: ['email', 'phone', 'name'],
  searchConsistency: 'immediate',
  customFields: true,
  convertRequires: [],
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: required,
    title: readWrite,
    ownerId: kept,
    organizationName: readWrite,
    website: readWrite,
    source: readWrite,
    leadStatus: kept,
    emails: readWrite,
    phones: readWrite,
    addresses: readWrite,
    converted: readOnly,
    convertedAt: unreadable,
    convertedContactId: readOnly,
    convertedOrganizationId: readOnly,
    convertedDealId: readOnly,
    status: readOnly,
  },
};
