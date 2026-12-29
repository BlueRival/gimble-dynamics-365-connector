// When opportunities were closed. Written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/opportunityclose (the vendor makes one
// when an opportunity is closed; statecode 1 is completed, and an opportunity that is opened again turns it to
// canceled; actualend is a date only, so the time is that of createdon)
import type { RemoteId } from '@gimble/core';
import type { CallContext, Outcome } from '@gimble/core/connector';
import { z } from 'zod';
import { namespace } from './api.js';
import { selectAll } from './query.js';

const Closing = z.looseObject({ _opportunityid_value: z.string().nullish(), createdon: z.string().nullish() });

/** When each of these deals was closed, as the vendor writes it. */
export async function closingsOf(
  ctx: CallContext,
  operation: string,
  ids: readonly RemoteId[],
): Promise<Outcome<ReadonlyMap<string, string>>> {
  const closings = new Map<string, string>();
  if (ids.length === 0) return { ok: true, value: closings };
  const values = ids.map((id) => `"${id}"`).join(',');
  const query = {
    $select: '_opportunityid_value,createdon',
    $filter: `${namespace}.In(PropertyName='opportunityid',PropertyValues=[${values}]) and statecode eq 1`,
  };
  const got = await selectAll(ctx, { operation, set: 'opportunitycloses', query }, Closing);
  if (!got.ok) return got;
  for (const { _opportunityid_value: id, createdon: at } of got.value) {
    if (id && at && at > (closings.get(id) ?? '')) closings.set(id, at);
  }
  return { ok: true, value: closings };
}
