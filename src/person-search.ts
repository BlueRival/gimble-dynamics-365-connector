// Searches of people by email address, phone number and full name, written from:
// webapi/query/filter-rows (eq on a text ignores case; an example filters on fullname)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import type { ObjectType, Page, SearchField, SearchQuery } from '@gimble/server';
import { type CallContext, fail, normalizeName, type Outcome } from '@gimble/server/connector';
import { emailColumns } from './map/points.js';
import { quoted } from './query.js';

const phoneColumns = ['telephone1', 'telephone2', 'mobilephone'] as const;

interface Handlers<Unified> {
  readonly search: (
    ctx: CallContext,
    query: { readonly condition: string; readonly cursor?: string },
  ) => Promise<Outcome<Page<Unified>>>;
}

/** The columns that can hold a value of this field, or nothing when people are not found by it. */
function columnsFor(field: SearchField): readonly string[] | undefined {
  if (field === 'email') return emailColumns;
  if (field === 'phone') return phoneColumns;
  return field === 'name' ? ['fullname'] : undefined;
}

/** Finds the people with exactly this email address or phone number, in any column for one, or this full name. */
export const personSearch =
  <Unified extends { readonly name: string }>(objectType: ObjectType, { search }: Handlers<Unified>) =>
  async (ctx: CallContext, { field, value, cursor }: SearchQuery): Promise<Outcome<Page<Unified>>> => {
    const columns = columnsFor(field);
    if (columns === undefined) {
      return fail('unsupported', `This CRM searches a ${objectType} by email, phone or name only.`);
    }
    const condition = `(${columns.map((column) => `${column} eq ${quoted(value.trim())}`).join(' or ')})`;
    const page = await search(ctx, { condition, ...(cursor === undefined ? {} : { cursor }) });
    if (!page.ok || field !== 'name') return page;
    const items = page.value.items.filter(({ name }) => normalizeName(name) === normalizeName(value));
    return { ok: true, value: { ...page.value, items } };
  };
