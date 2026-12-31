// How emails become unified emails and back, written from:
// reference/entities/email (description, the body; directioncode true is outgoing; senton, which can't be written;
// actualend, "the actual end date and time of the email"; sender; statuscode 2 completed, 3 sent and 4 received, all of
// statecode 1)
// Seen in a trial environment: the status Sent sets senton to the moment of the write, and Completed leaves it empty.
// activityparty-entity (1 is the sender, 2 a to recipient, 3 a cc recipient)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { type JsonObject, LoggedEmail, type LoggedEmailUpdate } from '@gimble/core';
import { bodyOf, type Outcome, textToHtml } from '@gimble/core/connector';
import type { Row } from '../vendor/record.js';
import { linksOf, linksSent, regarding } from './activity.js';
import { baseOf, ownerSent } from './base.js';
import { partiesAt } from './party.js';
import { entry, joinParts, text, type View } from './record.js';
import { instantOf } from './time.js';

const partyColumn = 'email_activity_parties';
const [sender, recipient, copied] = [1, 2, 3] as const;

const addressesOf = (record: Row, type: number) =>
  partiesAt(record, partyColumn, new Set([type])).flatMap(({ addressused: address }) => (address ? [address] : []));

/** When the email was: as sent, else as it was logged to be, else when the record was made. */
const momentOf = (record: Row) =>
  ['senton', 'actualend', 'createdon']
    .map((column) => instantOf(text(record, column)))
    .find((moment) => moment !== undefined);

/** The unified email of an email. */
export function emailOf(record: Row, view: View): LoggedEmail {
  return LoggedEmail.parse({
    ...baseOf(record, view),
    ...entry('subject', text(record, 'subject')),
    ...bodyOf(text(record, 'description')),
    ...entry('at', momentOf(record)),
    ...entry('direction', record['directioncode'] === false ? 'inbound' : 'outbound'),
    ...entry('from', text(record, 'sender')),
    to: addressesOf(record, recipient),
    cc: addressesOf(record, copied),
    links: linksOf(record, 'regardingobjectid'),
  });
}

type Direction = LoggedEmail['direction'];

/** A write of an email. `ended` completes the draft that a new email is. */
export type EmailWrite = LoggedEmailUpdate & { readonly ended?: Direction };

function partiesSent({ from, to, cc }: LoggedEmailUpdate): JsonObject {
  const party = (type: number) => (addressused: string) => ({ participationtypemask: type, addressused });
  const parties = [
    ...(from === undefined ? [] : [party(sender)(from)]),
    ...(to ?? []).map(party(recipient)),
    ...(cc ?? []).map(party(copied)),
  ];
  return parties.length === 0 ? {} : { [partyColumn]: parties };
}

const endSent = (direction: Direction | undefined): JsonObject =>
  direction === undefined ? {} : { statecode: 1, statuscode: direction === 'inbound' ? 4 : 2 };

/** The email columns to send for a create or an update of an email. */
export function emailSent(changes: EmailWrite): Outcome<JsonObject> {
  const { body, bodyHtml, direction } = changes;
  const plain = {
    ...entry('subject', changes.subject),
    ...entry('description', bodyHtml ?? (body === undefined ? undefined : textToHtml(body))),
    ...entry('actualend', changes.at),
    ...entry('directioncode', direction === undefined ? undefined : direction === 'outbound'),
    ...partiesSent(changes),
    ...endSent(changes.ended),
  };
  return joinParts([
    { ok: true, value: plain },
    ownerSent(changes.ownerId),
    linksSent(changes.links, regarding('email')),
  ]);
}
