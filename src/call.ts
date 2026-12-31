// Phone calls as unified calls. Written from:
// reference/entities/phonecall (subject is required)
// A call can only be made open, and is brought to its outcome after. One that has ended can still be changed. Both seen
// in a trial environment.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Call, CallCreate, CallUpdate } from '@gimble/core';
import type { CallContext, FeatureOf, ObjectHandler, Outcome } from '@gimble/core/connector';
import { common, kept, maxLinks, readWrite, required, unreadable } from './features.js';
import { makeThenEnd } from './making.js';
import { callOf, callSent } from './map/call.js';
import type { Stated } from './map/record.js';
import { editOf, recordHandlers } from './records.js';
import { withState } from './status.js';
import { tables } from './tables.js';
import { partiesOf } from './vendor/party.js';

const handlers = recordHandlers<Call, Stated<CallUpdate>>({
  objectType: 'call',
  read: callOf,
  sent: callSent,
  columns: ['actualstart'],
  expand: partiesOf('phonecall'),
});

/** Adds to a write the state that goes with the outcome it names. */
const ending = (ctx: CallContext, operation: string, changes: CallUpdate) =>
  withState(ctx, operation, { table: tables.call, field: 'outcome', status: changes.outcome, changes });

async function create(ctx: CallContext, { outcome, ...open }: CallCreate): Promise<Outcome<Call>> {
  if (outcome === undefined) return handlers.create(ctx, open);
  const after = await ending(ctx, 'call.create', { outcome });
  return after.ok ? makeThenEnd(ctx, { objectType: 'call', handlers, open, after: after.value }) : after;
}

export const calls = {
  list: handlers.list,
  get: handlers.get,
  create,
  update: async (ctx, id, edit) => {
    const changes = await ending(ctx, 'call.update', edit.changes);
    return changes.ok ? handlers.update(ctx, id, { ...editOf(edit), changes: changes.value }) : changes;
  },
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
} satisfies ObjectHandler<Call, CallCreate, CallUpdate>;

export const callFeatures: FeatureOf<'call'> = {
  ...common,
  searchFields: [],
  customFields: true,
  maxLinks,
  fields: {
    subject: required,
    body: readWrite,
    bodyHtml: unreadable,
    ownerId: kept,
    at: required,
    direction: kept,
    durationSeconds: readWrite,
    outcome: kept,
    phone: readWrite,
    links: kept,
  },
};
