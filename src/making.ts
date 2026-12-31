import type { ObjectType, RemoteId } from '@gimble/core';
import type { CallContext, Outcome } from '@gimble/core/connector';
import type { Edit } from './records.js';

/** A failure after a record was made, which names that record. */
export function afterMaking<T>(outcome: Outcome<T>, objectType: ObjectType, id: RemoteId): Outcome<T> {
  return outcome.ok ? outcome : { ...outcome, error: { ...outcome.error, partial: [{ objectType, id }] } };
}

interface Handlers<Unified, Changes> {
  readonly insert: (ctx: CallContext, changes: Changes) => Promise<Outcome<RemoteId>>;
  readonly update: (ctx: CallContext, id: RemoteId, edit: Edit<Changes>) => Promise<Outcome<Unified>>;
}

interface Making<Unified, Changes> {
  readonly objectType: ObjectType;
  readonly handlers: Handlers<Unified, Changes>;
  /** The record as it can be made. */
  readonly open: Changes;
  /** What can only be set once it is there. */
  readonly after: Changes;
}

/** Makes a record open, then brings it to its status: the vendor makes no record that has ended. */
export async function makeThenEnd<Unified, Changes>(
  ctx: CallContext,
  { objectType, handlers, open, after }: Making<Unified, Changes>,
): Promise<Outcome<Unified>> {
  const made = await handlers.insert(ctx, open);
  if (!made.ok) return made;
  return afterMaking(await handlers.update(ctx, made.value, { changes: after, clear: [] }), objectType, made.value);
}
