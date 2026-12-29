import type { ObjectType, RemoteId } from '@gimble/core';
import type { Outcome } from '@gimble/core/connector';

/** A failure after a record was made, which names that record. */
export function afterMaking<T>(outcome: Outcome<T>, objectType: ObjectType, id: RemoteId): Outcome<T> {
  return outcome.ok ? outcome : { ...outcome, error: { ...outcome.error, partial: [{ objectType, id }] } };
}
