// Shared deal SELECT (joins stage probability + company/contact names).
// Lives here, not in a route file — Next.js route files may only export
// route handlers.
import { qOne } from './db';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RefResult = { ok: true; value: string | null } | { ok: false; error: string };

// Normalize + validate a company_id/contact_id reference for deal writes.
// Empty string coerces to null; a malformed UUID or a nonexistent row is a
// 400 (never a 500 from the FK). The FKs still enforce integrity at the DB.
export async function resolveRef(
  table: 'companies' | 'contacts',
  raw: unknown,
  labelOverride?: string
): Promise<RefResult> {
  // labelOverride lets a second FK to the same table read correctly in
  // errors: tickets.assignee_id resolves against contacts but must not
  // report itself as contact_id.
  const label = labelOverride ?? (table === 'companies' ? 'company_id' : 'contact_id');
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    return { ok: false, error: `${label} malformed` };
  }
  const row = await qOne(`SELECT id FROM ${table} WHERE id = $1`, [raw]);
  if (!row) return { ok: false, error: `unknown ${label}: ${raw}` };
  return { ok: true, value: raw };
}

export const DEAL_SELECT = `SELECT d.id, d.name, d.company_id, d.contact_id, d.stage_key,
  s.label AS stage_label, s.probability AS stage_probability,
  d.amount_cents, d.lost_reason, d.external_system, d.external_id, d.created_at,
  co.name AS company_name, c.display_name AS contact_name
  FROM deals d
  LEFT JOIN deal_stages s ON s.key = d.stage_key
  LEFT JOIN companies co ON co.id = d.company_id
  LEFT JOIN contacts c ON c.id = d.contact_id`;
