// Accounts as unified organizations. Written from:
// reference/entities/account
// webapi/query/filter-rows (text comparisons ignore case; contains)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { Organization, OrganizationCreate, OrganizationUpdate, Page, SearchQuery } from '@gimble/core';
import {
  type CallContext,
  fail,
  type FeatureOf,
  normalizeDomain,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from '@gimble/core/connector';
import { common, kept, createOnly, readOnly, readWrite, required } from './features.js';
import { accountSent, organizationOf } from './map/organization.js';
import { quoted } from './query.js';
import { editOf, recordHandlers } from './records.js';

const handlers = recordHandlers<Organization, OrganizationUpdate>({
  objectType: 'organization',
  read: organizationOf,
  sent: accountSent,
  columns: ['statecode'],
  active: 'statecode eq 0',
});

/** How a search finds its rows, and which of them have the value exactly. */
function matchOf({ field, value }: SearchQuery) {
  if (field === 'name') {
    const name = normalizeName(value);
    const same = (organization: Organization) => normalizeName(organization.name) === name;
    return { condition: `name eq ${quoted(value.trim())}`, same };
  }
  const domain = normalizeDomain(value);
  const same = (organization: Organization) => organization.domain === domain;
  return { condition: `contains(websiteurl,${quoted(domain)})`, same };
}

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Organization>>> {
  if (query.field !== 'name' && query.field !== 'domain') {
    return fail('unsupported', 'This CRM searches organizations by name or domain only.');
  }
  if (query.field === 'domain' && normalizeDomain(query.value) === '') return { ok: true, value: { items: [] } };
  const { condition, same } = matchOf(query);
  const { cursor } = query;
  const page = await handlers.search(ctx, { condition, ...(cursor === undefined ? {} : { cursor }) });
  return page.ok ? { ok: true, value: { ...page.value, items: page.value.items.filter(same) } } : page;
}

export const organizations: ObjectHandler<Organization, OrganizationCreate, OrganizationUpdate> = {
  list: handlers.list,
  get: handlers.get,
  create: handlers.create,
  update: (ctx, id, edit) => handlers.update(ctx, id, editOf(edit)),
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
  search,
};

export const organizationFeatures: FeatureOf<'organization'> = {
  types: [{ key: 'company', label: 'Company' }],
  ...common,
  searchFields: ['domain', 'name'],
  searchConsistency: 'immediate',
  customFields: true,
  fields: {
    type: createOnly,
    name: required,
    domain: { ...readWrite, writtenThrough: 'website' },
    website: readWrite,
    industry: readWrite,
    description: readWrite,
    employeeCount: readWrite,
    annualRevenue: readWrite,
    emails: readOnly,
    status: readOnly,
    phones: readWrite,
    addresses: readWrite,
    parentOrganizationId: readWrite,
    ownerId: kept,
  },
};
