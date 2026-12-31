// How accounts become unified organizations and back, written from:
// reference/entities/account
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { Organization, type OrganizationUpdate, EmailAddress, type JsonObject } from '@gimble/core';
import { domainToWebsite, normalizeDomain, type Outcome } from '@gimble/core/connector';
import { tables } from '../tables.js';
import type { Row } from '../vendor/record.js';
import { baseOf, baseUnified, ownerSent } from './base.js';
import type { UnifiedFields } from './fields.js';
import { fieldLinkSent, type Relationship } from './links.js';
import { addressesOf, addressesSent, phonesOf, phonesSent, type Points, pointsUnified } from './points.js';
import {
  amountAt,
  clearedSent,
  countAt,
  currencySent,
  customSent,
  entry,
  joinParts,
  linkedId,
  optionAt,
  optionSent,
  text,
  type View,
} from './record.js';

const points: Points = {
  noun: 'an organization',
  phones: { work: 'telephone1', other: 'telephone2', fax: 'fax' },
  addresses: { billing: 'address1', shipping: 'address2' },
};
const links: readonly Relationship[] = [{ column: 'parentaccountid', table: 'account', name: 'parentaccountid' }];

export const accountUnified: UnifiedFields = {
  ...baseUnified,
  accountid: 'id',
  name: 'name',
  websiteurl: 'website',
  industrycode: 'industry',
  description: 'description',
  numberofemployees: 'employeeCount',
  revenue: 'annualRevenue',
  parentaccountid: 'parentOrganizationId',
  emailaddress1: 'emails',
  statecode: 'status',
  ...pointsUnified(points),
};

function emailOf(record: Row) {
  const { data } = EmailAddress.safeParse({ address: text(record, 'emailaddress1'), kind: 'work', primary: true });
  return data === undefined ? [] : [data];
}

/** The unified organization of an account. A deactivated or merged account is archived. */
export function organizationOf(record: Row, view: View): Organization {
  const website = text(record, 'websiteurl');
  return Organization.parse({
    type: 'company',
    ...baseOf(record, view),
    name: text(record, 'name') ?? record.id,
    ...entry('website', website),
    ...entry('domain', website === undefined ? undefined : normalizeDomain(website)),
    ...entry('industry', optionAt(record, 'industrycode')),
    ...entry('description', text(record, 'description')),
    ...entry('employeeCount', countAt(record, 'numberofemployees')),
    ...entry('annualRevenue', amountAt(record, 'revenue', view)),
    ...entry('parentOrganizationId', linkedId(record, 'parentaccountid')),
    emails: emailOf(record),
    phones: phonesOf(record, points),
    addresses: addressesOf(record, points),
    status: record['statecode'] === 1 ? 'archived' : 'active',
  });
}

/** The account columns to send for a create or an update of an organization. The fields to clear are emptied first. */
export function accountSent(given: OrganizationUpdate, view: View, emptied: readonly string[]): Outcome<JsonObject> {
  const written = domainToWebsite({ changes: given, clear: emptied });
  if (!written.ok) return written;
  const { changes, clear } = written.value;
  const { annualRevenue: revenue } = changes;
  const plain = {
    ...entry('name', changes.name),
    ...entry('websiteurl', changes.website),
    ...entry('description', changes.description),
    ...entry('numberofemployees', changes.employeeCount),
    ...entry('revenue', revenue === undefined ? undefined : Number(revenue.amount)),
  };
  return joinParts([
    { ok: true, value: clearedSent(accountUnified, clear, links) },
    { ok: true, value: plain },
    optionSent('industry', 'industrycode', changes.industry),
    fieldLinkSent('parentOrganizationId', 'parentaccountid', {
      table: tables.organization,
      id: changes.parentOrganizationId,
    }),
    ownerSent(changes.ownerId),
    phonesSent(changes.phones, points),
    addressesSent(changes.addresses, points),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
