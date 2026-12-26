// Shared sequence helpers (O5). Lives here, not in a route file — Next.js
// route files may only export route handlers.
//
// Model (all data, no enums in code beyond validation lists):
// - sequences: name + description.
// - sequence_steps: step_order, channel (email/text/call/task as stored
//   text values), delay_days (offset in days from enrollment), template
//   (message body), exit_condition (NULL = sequence default: reply or
//   booking exits; 'reply' | 'booking' | 'reply_or_booking' | 'none').
// - sequence_enrollments: a contact (and optionally a deal) in a sequence.
// - sequence_exit_events: a recorded reply/booking event. A step execution
//   is a DRY RUN only — sequence_step_executions logs a preview, never
//   sends a real message. No background jobs, no scheduler, no LLM:
//   enrollment status is COMPUTED at read time (same pattern as O4's
//   computed is_overdue), so it can never go stale.
// - sequence_step_progress: per-enrollment, per-step status
//   (pending/done/skipped); created at enrollment time for the steps that
//   exist then, upserted by the enrollment PATCH.
//
// Computed enrollment status, in precedence order:
//   exited — a recorded exit event whose kind is permitted by the
//     effective exit set: the union of all non-NULL step exit_conditions
//     ('reply_or_booking' expands to both kinds, 'none' contributes
//     nothing); when every step's exit_condition is NULL, the default
//     set is {reply, booking}. NULL steps contribute NOTHING to the
//     union — a NULL step never re-imposes the default on a sequence
//     whose other steps pin conditions (O5 fix round: the UI used to
//     label every NULL step "exits on reply or booking (default)").
//   KNOWN LIMITATION (QA #6, documented, not guarded): status is
//     computed, never frozen, so it can resurrect. Editing a step's
//     exit_condition retroactively re-evaluates old exit events (an
//     exited enrollment can return to active if its qualifying
//     condition is edited away), and deleting a qualifying exit event
//     via DELETE .../exit-events/[eventId] does the same. Only exited
//     is terminal for progress: a completed enrollment can reopen to
//     active when a step is marked back to 'pending' (see the
//     enrollment PATCH route comment). Guarding exit_condition edits
//     on sequences with exited enrollments was considered and left
//     out as a product call — the computed rule stays the source of
//     truth.
//   KNOWN LIMITATION (QA #7, demo-scale acceptable): the one-active-
//     enrollment and duplicate-name checks run outside any transaction
//     and no DB constraint backs them, so concurrent writes could
//     double-enroll or duplicate a name. A partial unique index cannot
//     express the computed-status rule; a real fix needs serialization
//     or an explicit status column, not a quick constraint.
//   FUTURE FILTER NOTE (QA #9): if a list endpoint ever gains a
//     ?status= filter, it MUST wrap this SELECT as a subquery (as the
//     enrollment POST duplicate check does) — Postgres cannot filter
//     on the computed CASE alias in the same WHERE clause.
//   completed — every step has a done/skipped progress row and no
//     qualifying exit event (a sequence with zero steps reads completed:
//     there is nothing to do).
//   active — otherwise.
// SOW v2 constraint: this is THE one automation path (O5 sequences +
// sync webhooks). No second automation system per module, no visual
// workflow builder, no universal workflow engine — steps are data rows.
import { qOne } from './db';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CHANNELS = ['email', 'text', 'call', 'task'] as const;
export type Channel = (typeof CHANNELS)[number];

export const EXIT_CONDITIONS = ['reply', 'booking', 'reply_or_booking', 'none'] as const;
export type ExitCondition = (typeof EXIT_CONDITIONS)[number];

export const EXIT_EVENT_KINDS = ['reply', 'booking'] as const;
export type ExitEventKind = (typeof EXIT_EVENT_KINDS)[number];

export const STEP_STATUSES = ['pending', 'done', 'skipped'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

// An exit event qualifies (exits the enrollment) when its kind is in the
// effective exit set for the enrollment's sequence. `e` is the alias of
// the sequence_exit_events row, `en` the alias of the enrollment row.
export function exitQualifiesSql(e: string, en: string): string {
  return `(
    EXISTS (SELECT 1 FROM sequence_steps st
            WHERE st.sequence_id = ${en}.sequence_id
              AND st.exit_condition IS NOT NULL
              AND (st.exit_condition = 'reply_or_booking' OR st.exit_condition = ${e}.kind))
    OR NOT EXISTS (SELECT 1 FROM sequence_steps st
                   WHERE st.sequence_id = ${en}.sequence_id
                     AND st.exit_condition IS NOT NULL)
  )`;
}

// Shared enrollment SELECT: joins sequence/contact/deal names and computes
// status + exit_reason + step counts in SQL, so the API and the list view
// cannot drift on what "exited" means.
export const ENROLLMENT_SELECT = `SELECT en.id, en.sequence_id, en.contact_id, en.deal_id,
  en.created_at, s.name AS sequence_name, c.display_name AS contact_name,
  d.name AS deal_name,
  CASE WHEN EXISTS (SELECT 1 FROM sequence_exit_events e
                    WHERE e.enrollment_id = en.id
                      AND ${exitQualifiesSql('e', 'en')})
       THEN 'exited'
       WHEN NOT EXISTS (SELECT 1 FROM sequence_steps st
                         WHERE st.sequence_id = en.sequence_id
                           AND NOT EXISTS (SELECT 1 FROM sequence_step_progress p
                                           WHERE p.enrollment_id = en.id
                                             AND p.step_id = st.id
                                             AND p.status IN ('done', 'skipped')))
       THEN 'completed'
       ELSE 'active' END AS status,
  (SELECT e.kind FROM sequence_exit_events e
   WHERE e.enrollment_id = en.id AND ${exitQualifiesSql('e', 'en')}
   ORDER BY e.created_at ASC, e.id ASC LIMIT 1) AS exit_reason,
  (SELECT e.note FROM sequence_exit_events e
   WHERE e.enrollment_id = en.id AND ${exitQualifiesSql('e', 'en')}
   ORDER BY e.created_at ASC, e.id ASC LIMIT 1) AS exit_note,
  (SELECT count(*)::int FROM sequence_steps st
   WHERE st.sequence_id = en.sequence_id) AS step_count,
  (SELECT count(*)::int FROM sequence_step_progress p
   JOIN sequence_steps st ON st.id = p.step_id
   WHERE p.enrollment_id = en.id AND p.status IN ('done', 'skipped')) AS steps_done
  FROM sequence_enrollments en
  LEFT JOIN sequences s ON s.id = en.sequence_id
  LEFT JOIN contacts c ON c.id = en.contact_id
  LEFT JOIN deals d ON d.id = en.deal_id`;

export async function sequenceExists(id: string): Promise<boolean> {
  const row = await qOne('SELECT id FROM sequences WHERE id = $1', [id]);
  return row !== null;
}

export type RefResult = { ok: true; value: string | null } | { ok: false; error: string };

// Same 400-not-500 rule as deals.resolveRef, for tables it does not cover
// (sequences, deals as an enrollment target).
export async function resolveSeqRef(
  table: 'sequences' | 'deals',
  raw: unknown
): Promise<RefResult> {
  const label = table === 'sequences' ? 'sequence_id' : 'deal_id';
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    return { ok: false, error: `${label} malformed` };
  }
  const row = await qOne(`SELECT id FROM ${table} WHERE id = $1`, [raw]);
  if (!row) return { ok: false, error: `unknown ${label}: ${raw}` };
  return { ok: true, value: raw };
}

export type IntResult = { ok: true; value: number | null } | { ok: false; error: string };

// delay_days / step_order: null/empty => null (caller supplies the default);
// otherwise a non-negative integer. A float, negative, boolean, or
// garbage string is a 400, never a Postgres error (booleans used to
// coerce via Number(true) === 1 — QA #8, fixed here; the POST channel
// null-to-'email' default is left as a documented watch item).
// PATCH null rule (QA #5): the step PATCH route 400s on explicit null
// for delay_days/step_order (both columns are NOT NULL, so "clear" is
// impossible), while template/exit_condition null actively clears
// (nullable columns). Null clears only what the schema allows.
export function parseNonNegInt(raw: unknown, label: string): IntResult {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw === 'boolean') {
    return { ok: false, error: `${label} must be a non-negative integer` };
  }
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    return { ok: false, error: `${label} must be a non-negative integer` };
  }
  return { ok: true, value: n };
}
