// The state that goes with a status, which the vendor wants beside it, written from:
// webapi/reference/statusattributemetadata and webapi/reference/statusoptionmetadata (State, of each option)
// Seen in a trial environment: a status of another state than the record is in is refused (0x80048408).
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { CallContext, Outcome } from '@gimble/core/connector';
import { z } from 'zod';
import { namespace } from './api.js';
import { classify } from './classify.js';
import { invalid } from './map/record.js';
import { request } from './query.js';
import type { Table } from './tables.js';

const Statuses = z.looseObject({
  OptionSet: z.looseObject({ Options: z.array(z.looseObject({ Value: z.number().int(), State: z.number().int() })) }),
});

interface Named {
  readonly table: Table;
  /** The unified field that names the status. */
  readonly field: string;
  readonly status: string;
}

/** The state of a status, also of one that an administrator added. */
export async function stateOf(
  ctx: CallContext,
  operation: string,
  { table, field, status }: Named,
): Promise<Outcome<number>> {
  const column = `EntityDefinitions(LogicalName='${table.name}')/Attributes(LogicalName='statuscode')`;
  const target = request(ctx, operation, `${column}/${namespace}.StatusAttributeMetadata`);
  const query = { $select: 'LogicalName', $expand: 'OptionSet' };
  const got = await ctx.http.json({ ...target, query }, Statuses, classify);
  if (!got.ok) return got;
  const option = got.value.value.OptionSet.Options.find(({ Value }) => String(Value) === status);
  return option === undefined
    ? invalid(field, 'This CRM account has no such option. The field definition lists the options.')
    : { ok: true, value: option.State };
}
