// Global search across the office's records. Read-only, parameterized SQL.
// ILIKE substring matching is plenty for an office-sized CRM (hundreds to a
// few thousand rows); a trigram index can come later if it ever needs one.
import { q } from './db';
import { likePattern, MIN_QUERY, normalizeQuery, phoneDigits } from './search-query.mjs';

export type SearchHit = { kind: 'contact' | 'company' | 'deal' | 'ticket'; id: string; title: string; detail: string | null; href: string };
export type SearchResults = { query: string; total: number; groups: Record<SearchHit['kind'], SearchHit[]> };

const PER_KIND = 8;
const DIGITS = `regexp_replace(coalesce(%COL%, ''), '\\D', '', 'g')`;
const digitsOf = (col: string) => DIGITS.replace('%COL%', col);
// Same rule as storedPhoneMatchesQuery: the stored digits contain the
// query, or a long stored number is contained in a longer query (extension).
const phoneMatch = (col: string) => {
  const digits = digitsOf(col);
  return `($2::text IS NOT NULL AND (${digits} LIKE $2 OR (length(${digits}) >= 7 AND $2 LIKE '%' || ${digits} || '%')))`;
};

export async function searchAll(raw: unknown): Promise<SearchResults> {
  const query = normalizeQuery(raw);
  const empty: SearchResults = { query, total: 0, groups: { contact: [], company: [], deal: [], ticket: [] } };
  if (query.length < MIN_QUERY) return empty;
  const pat = likePattern(query);
  const digits = phoneDigits(query);
  const dpat = digits ? `%${digits}%` : null;

  const [contacts, companies, deals, tickets] = await Promise.all([
    q<{ id: string; display_name: string; email: string | null; phone: string | null; company_name: string | null }>(
      `SELECT c.id, c.display_name, c.email, c.phone, co.name AS company_name
       FROM contacts c LEFT JOIN companies co ON co.id = c.company_id
       WHERE c.display_name ILIKE $1 ESCAPE '\\' OR c.email ILIKE $1 ESCAPE '\\' OR c.phone ILIKE $1 ESCAPE '\\' OR co.name ILIKE $1 ESCAPE '\\'
          OR ${phoneMatch('c.phone')}
       ORDER BY (c.display_name ILIKE $3 ESCAPE '\\') DESC, c.display_name ASC LIMIT ${PER_KIND}`,
      [pat, dpat, pat.slice(1)],
    ),
    q<{ id: string; name: string; phone: string | null; website: string | null }>(
      `SELECT id, name, phone, website FROM companies
       WHERE name ILIKE $1 ESCAPE '\\' OR website ILIKE $1 ESCAPE '\\' OR phone ILIKE $1 ESCAPE '\\'
          OR ${phoneMatch('phone')}
       ORDER BY (name ILIKE $3 ESCAPE '\\') DESC, name ASC LIMIT ${PER_KIND}`,
      [pat, dpat, pat.slice(1)],
    ),
    q<{ id: string; name: string; stage_label: string | null; amount_cents: string | number | null; company_id: string | null; contact_id: string | null; company_name: string | null }>(
      `SELECT d.id, d.name, s.label AS stage_label, d.amount_cents, d.company_id, d.contact_id, co.name AS company_name
       FROM deals d LEFT JOIN deal_stages s ON s.key = d.stage_key LEFT JOIN companies co ON co.id = d.company_id
       LEFT JOIN contacts c ON c.id = d.contact_id
       WHERE d.name ILIKE $1 ESCAPE '\\' OR co.name ILIKE $1 ESCAPE '\\' OR c.display_name ILIKE $1 ESCAPE '\\'
       ORDER BY (d.name ILIKE $2 ESCAPE '\\') DESC, d.created_at DESC LIMIT ${PER_KIND}`,
      [pat, pat.slice(1)],
    ),
    q<{ id: string; title: string; stage_label: string | null; priority: string; company_id: string | null; contact_id: string | null; company_name: string | null }>(
      `SELECT t.id, t.title, ts.label AS stage_label, t.priority, t.company_id, t.contact_id, co.name AS company_name
       FROM tickets t LEFT JOIN ticket_stages ts ON ts.key = t.stage_key LEFT JOIN companies co ON co.id = t.company_id
       WHERE t.title ILIKE $1 ESCAPE '\\' OR t.description ILIKE $1 ESCAPE '\\' OR co.name ILIKE $1 ESCAPE '\\'
       ORDER BY (t.title ILIKE $2 ESCAPE '\\') DESC, t.created_at DESC LIMIT ${PER_KIND}`,
      [pat, pat.slice(1)],
    ),
  ]);

  const money = (c: string | number | null) =>
    c === null ? 'Unpriced' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(c) / 100);
  // Deals and tickets have no page of their own yet: link to the company
  // (or contact) record that shows them, else the board that lists them.
  const recordHref = (companyId: string | null, contactId: string | null, fallback: string) =>
    companyId ? `/companies/${companyId}` : contactId ? `/contacts/${contactId}` : fallback;

  const groups: SearchResults['groups'] = {
    contact: contacts.map((r) => ({ kind: 'contact', id: r.id, title: r.display_name, detail: [r.company_name, r.email, r.phone].filter(Boolean).join(' · ') || null, href: `/contacts/${r.id}` })),
    company: companies.map((r) => ({ kind: 'company', id: r.id, title: r.name, detail: [r.phone, r.website].filter(Boolean).join(' · ') || null, href: `/companies/${r.id}` })),
    deal: deals.map((r) => ({ kind: 'deal', id: r.id, title: r.name, detail: [r.stage_label, money(r.amount_cents), r.company_name].filter(Boolean).join(' · '), href: recordHref(r.company_id, r.contact_id, '/pipeline') })),
    ticket: tickets.map((r) => ({ kind: 'ticket', id: r.id, title: r.title, detail: [r.stage_label, `${r.priority} priority`, r.company_name].filter(Boolean).join(' · '), href: recordHref(r.company_id, r.contact_id, '/workspace') })),
  };
  const total = Object.values(groups).reduce((n, g) => n + g.length, 0);
  return { query, total, groups };
}
