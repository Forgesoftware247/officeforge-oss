// Shared ticket helpers (O4). Lives here, not in a route file — Next.js
// route files may only export route handlers.
import { qOne } from './db';
import { hasRealCalendarDate } from './iso-timestamp.mjs';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

// Stages that count as closed for SLA purposes. Overdue is COMPUTED, never
// stored: an open ticket (any stage outside this set) whose sla_due_at is
// in the past reads overdue. No background job in v0 — the comparison
// happens in SQL at read time, so it can never go stale.
export const CLOSED_STAGES = ['resolved', 'closed'];

// Shared ticket SELECT: joins stage label + company/contact/assignee names
// and computes is_overdue in SQL. The closed-stage set is derived from
// CLOSED_STAGES (never hardcoded here) so the API and the list view
// cannot drift on overdue.
const CLOSED_STAGES_SQL = CLOSED_STAGES.map((s) => `'${s}'`).join(', ');
export const TICKET_SELECT = `SELECT t.id, t.title, t.description, t.company_id, t.contact_id,
  t.assignee_id, t.stage_key, s.label AS stage_label, t.priority, t.sla_due_at,
  (t.sla_due_at IS NOT NULL AND t.sla_due_at < now()
   AND t.stage_key NOT IN (${CLOSED_STAGES_SQL})) AS is_overdue,
  t.created_at, co.name AS company_name, c.display_name AS contact_name,
  a.display_name AS assignee_name
  FROM tickets t
  LEFT JOIN ticket_stages s ON s.key = t.stage_key
  LEFT JOIN companies co ON co.id = t.company_id
  LEFT JOIN contacts c ON c.id = t.contact_id
  LEFT JOIN contacts a ON a.id = t.assignee_id`;

export async function stageExists(key: string): Promise<boolean> {
  const row = await qOne('SELECT key FROM ticket_stages WHERE key = $1', [key]);
  return row !== null;
}

export type SlaResult = { ok: true; value: string | null } | { ok: false; error: string };

// sla_due_at must be null/empty (=> NULL) or a real ISO-8601 timestamp.
// A datetime-local value ("2026-11-20T12:00", no zone) is accepted and
// stored as given; Postgres interprets it in the session timezone. The
// regex + Date.parse pair rejects both garbage strings and impossible
// dates (e.g. month 13) that a regex alone would pass.
const SLA_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

export function parseSlaDue(raw: unknown): SlaResult {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !SLA_RE.test(raw)) {
    return { ok: false, error: 'sla_due_at must be an ISO-8601 timestamp or null' };
  }
  // Date.parse accepts 2026-02-30 (it rolls to March). Postgres does not,
  // and that mismatch used to 500 the ticket and activity routes.
  if (!hasRealCalendarDate(raw)) {
    return { ok: false, error: 'sla_due_at is not a real timestamp' };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    return { ok: false, error: 'sla_due_at is not a real timestamp' };
  }
  return { ok: true, value: raw };
}

// Normalize a sla_due_at value for a client-component prop: pg returns
// TIMESTAMPTZ as a Date, but client props must be plain strings. The
// datetime-local input wants LOCAL wall time ("YYYY-MM-DDTHH:mm"), so
// render the stored instant in the server's local timezone — NOT by
// slicing toISOString(), which is UTC and would shift the displayed
// time by the UTC offset (6h for Gulfport). This pairs with the client
// sending an offset-aware ISO string (see Forms.tsx slaToIso): the
// instant round-trips, and the edit form shows the same local time back.
function toLocalWallTime(d: Date): string | null {
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function normSlaDue(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return toLocalWallTime(v);
  if (typeof v === 'string') {
    const d = new Date(v);
    // An offset-aware / Z-suffixed string parses to an instant: render
    // it in local wall time. A zone-less string has no instant to
    // convert, so keep its wall-time prefix as-is.
    if (/Z|[+-]\d{2}:?\d{2}$/.test(v) && !Number.isNaN(d.getTime())) return toLocalWallTime(d);
    return v.slice(0, 16) || null;
  }
  return null;
}
