// How opportunities become unified deals and back, written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/opportunity (statecode 0 open, 1 won, 2
// lost; estimatedvalue, which the vendor works out from the products unless
// isrevenuesystemcalculated is false; estimatedclosedate; actualclosedate; closeprobability; parentaccountid and
// parentcontactid; statuscode, whose statuses of a lost deal are the lost reasons; originatingleadid, the lead)
import { Deal, type DealUpdate, Decimal, type JsonObject, RemoteId } from '@gimble/core';
import type { Outcome } from '@gimble/core/connector';
import { z } from 'zod';
import { tables } from '../tables.js';
import type { Row } from '../vendor/record.js';
import { baseOf, baseUnified, ownerSent } from './base.js';
import type { UnifiedFields } from './fields.js';
import { fieldLinkSent, type Relationship } from './links.js';
import { endStage, isLostStage, outsidePlace } from './pipeline.js';
import {
  amountAt,
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  linkedId,
  numberAt,
  optionAt,
  optionSent,
  type Part,
  text,
  type View,
} from './record.js';
import { dateOf, instantOf } from './time.js';

const links: readonly Relationship[] = [
  { column: 'parentaccountid', table: 'account', name: 'parentaccountid' },
  { column: 'parentcontactid', table: 'contact', name: 'parentcontactid' },
];

export const opportunityUnified: UnifiedFields = {
  ...baseUnified,
  opportunityid: 'id',
  name: 'name',
  estimatedvalue: 'amount',
  closeprobability: 'probability',
  estimatedclosedate: 'closeDate',
  parentaccountid: 'organizationId',
  parentcontactid: 'contactIds',
  statecode: 'outcome',
};

/** The fields that are not columns of an opportunity: a part of its status, and the source of its lead. */
export const reasonKey = 'statuscode.lost';
export const sourceKey = 'originatingleadid.leadsourcecode';
export const derivedUnified: UnifiedFields = { [reasonKey]: 'lostReason', [sourceKey]: 'source' };
const Lead = z.looseObject({ leadsourcecode: z.number().int() });

/** The place of an opportunity in its flow, which deal.ts adds to the row. */
export const placeColumn = 'gimble.place';
/** When an opportunity was closed, which deal.ts adds to the row. */
export const closingColumn = 'gimble.closing';
const Place = z.object({ pipelineId: RemoteId, stageId: RemoteId });
export type Place = z.infer<typeof Place>;

export const outcomeOf = (state: number | undefined) => (['open', 'won', 'lost'] as const)[state ?? 0] ?? 'open';

function placeOf(record: Row) {
  const outcome = outcomeOf(numberAt(record, 'statecode'));
  const { pipelineId, stageId } = Place.safeParse(record[placeColumn]).data ?? outsidePlace;
  return { pipelineId, stageId: outcome === 'open' ? stageId : endStage(outcome, pipelineId), outcome };
}

/** The unified deal of an opportunity. */
export function dealOf(record: Row, view: View): Deal {
  const contact = linkedId(record, 'parentcontactid');
  const place = placeOf(record);
  const closed = place.outcome === 'open' ? undefined : dateOf(text(record, 'actualclosedate'));
  return Deal.parse({
    ...baseOf(record, view),
    name: text(record, 'name') ?? record.id,
    ...entry('amount', amountAt(record, 'estimatedvalue', view)),
    ...entry('probability', Decimal.safeParse(String(numberAt(record, 'closeprobability'))).data),
    ...entry('closeDate', closed ?? dateOf(text(record, 'estimatedclosedate'))),
    ...entry('organizationId', linkedId(record, 'parentaccountid')),
    ...place,
    ...entry('lostReason', place.outcome === 'lost' ? optionAt(record, 'statuscode') : undefined),
    ...entry('source', Lead.safeParse(record['originatingleadid']).data?.leadsourcecode.toString()),
    ...entry('closedAt', instantOf(text(record, closingColumn))),
    contactIds: contact === undefined ? [] : [contact],
    status: 'active',
  });
}

function contactSent(contactIds: DealUpdate['contactIds']): Part {
  if (contactIds === undefined) return { ok: true, value: {} };
  const [first, ...rest] = contactIds;
  if (rest.length > 0) return invalid('contactIds', 'This CRM links one contact to a deal. Send at most one.');
  if (first === undefined) return { ok: true, value: { parentcontactid: null } };
  return fieldLinkSent('contactIds.0', 'parentcontactid', { table: tables.contact, id: first });
}

/** The lost reason of a deal that is lost already. With a lost stage it goes along when the deal is lost. */
function reasonSent({ lostReason, stageId }: DealUpdate, { definitions }: View): Part {
  if (lostReason === undefined) return { ok: true, value: {} };
  const reasons = definitions.find(({ key }) => key === reasonKey)?.options ?? [];
  if (!reasons.some(({ key }) => key === lostReason)) {
    return invalid('lostReason', 'This CRM account has no such option. The field definition lists the options.');
  }
  if (stageId === undefined) return optionSent('lostReason', 'statuscode', lostReason);
  if (isLostStage(stageId)) return { ok: true, value: {} };
  return invalid('lostReason', 'This CRM keeps a lost reason only on a lost deal. Send it with a lost stage.');
}

function amountSent(amount: DealUpdate['amount']): JsonObject {
  return amount === undefined ? {} : { estimatedvalue: Number(amount.amount), isrevenuesystemcalculated: false };
}

function probabilitySent(probability: string | undefined): Part {
  if (probability === undefined) return { ok: true, value: {} };
  const value = Number(probability);
  if (!Number.isInteger(value)) return invalid('probability', 'This CRM keeps a probability as a whole number.');
  return { ok: true, value: { closeprobability: value } };
}

/** The opportunity columns to send. The stage is not one of them: deal.ts moves the deal in its flow. */
export function dealSent(changes: DealUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = { ...entry('name', changes.name), ...entry('estimatedclosedate', changes.closeDate) };
  return joinParts([
    { ok: true, value: clearedSent(opportunityUnified, clear, links) },
    { ok: true, value: { ...plain, ...amountSent(changes.amount) } },
    probabilitySent(changes.probability),
    fieldLinkSent('organizationId', 'parentaccountid', { table: tables.organization, id: changes.organizationId }),
    contactSent(changes.contactIds),
    reasonSent(changes, view),
    ownerSent(changes.ownerId),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
