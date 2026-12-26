// Shared marketing helpers (O7). Lives here, not in a route file —
// Next.js route files may only export route handlers.
//
// Attribution is COMPUTED at read time from form_submissions (same
// pattern as O6's dashboard aggregates): no aggregate is ever stored,
// so a campaign's figures can never drift from its submissions. The
// attribution columns on contacts/deals (see SCHEMA_SQL) are last-touch
// display only — the stable counts below come from submissions, which
// never change meaning when a contact is re-linked by a later campaign.
//
// SOW v2 constraints honored here:
// - No stored aggregates, no background jobs, no scheduler, no sends.
// - Counts/durations only, never a diagnosis ("campaign X is failing
//   because…") — the organizational-intelligence layer stays shelved.
// - The conditional-visibility rule is form logic, not automation:
//   isFieldVisible only decides whether a submitted answer counts; it
//   never triggers, schedules, or sends anything.
// - One automation path only: a form may NOTE a sequence
//   (note_sequence_id), but nothing here enrolls anyone or executes a
//   step. Sequences stay O5's job.
import { q, qOne } from './db';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Dedup key: (form_id, normalized email). Normalization is trim +
// lowercase, so " Jane@Example.com " and "jane@example.com" are the same
// submitter. An absent/blank email normalizes to null, which never
// collides (the partial unique index agrees) — email-less submissions
// each get their own row and link no contact.
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  return v === '' ? null : v;
}

export type IntakeFieldRow = {
  id: string;
  form_id: string;
  label: string;
  field_type: string;
  required: boolean;
  sort_order: number;
  condition_field_id: string | null;
  condition_value: string | null;
};

// A field with no condition is always visible. A conditional field is
// visible only when the submitted value of its condition field equals
// the condition value. Conditions evaluate against the submitted
// values, regardless of whether the condition field itself is visible —
// so the rule is deterministic on both the client (which hides fields
// live) and the server (which re-checks requiredness). Hidden fields'
// answers are dropped, never stored.
//
// S-3: the submitted answer is TRIMMED before comparison. Field
// creation trims condition_value, so a padded answer (" other") must
// match "other" — otherwise the padding silently disables a required
// conditional field. The stored answer itself is NOT trimmed; only the
// comparison is.
export function isFieldVisible(
  field: IntakeFieldRow,
  values: Record<string, string>
): boolean {
  if (!field.condition_field_id) return true;
  const answer = values[field.condition_field_id];
  if (answer === undefined) return false;
  return answer.trim() === field.condition_value;
}

// Terminal stages of the seeded deal pipeline: the end states a deal
// reaches by later movement, never by intake routing. Intake forms
// must not route NEW deals directly here (S-5); the form-creation
// route rejects these keys, and the submit route clamps any legacy
// form's terminal stage back to 'new' as a defense in depth.
export const TERMINAL_DEAL_STAGE_KEYS = ['won', 'lost'];

export type CampaignAttribution = {
  campaign_id: string;
  submissions: number;
  contacts_linked: number;
  deals_created: number;
  deals_won_value_cents: number;
};

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

export async function getCampaignAttribution(
  campaignId: string
): Promise<CampaignAttribution> {
  const counts = await qOne<Record<string, unknown>>(
    `SELECT count(s.id)::int AS submissions,
            count(DISTINCT s.contact_id)::int AS contacts_linked,
            count(DISTINCT s.deal_id)::int AS deals_created
     FROM form_submissions s JOIN intake_forms f ON f.id = s.form_id
     WHERE f.campaign_id = $1`,
    [campaignId]
  );
  // Won value counts each linked deal ONCE (DISTINCT deal_id first),
  // then sums only deals currently in the 'won' stage — a deal that
  // later moves to won still counts, because attribution follows the
  // deal, not the submission moment.
  const won = await qOne<Record<string, unknown>>(
    `SELECT COALESCE(SUM(d.amount_cents), 0) AS won_value_cents
     FROM (SELECT DISTINCT s.deal_id FROM form_submissions s
           JOIN intake_forms f ON f.id = s.form_id
           WHERE f.campaign_id = $1 AND s.deal_id IS NOT NULL) dd
     JOIN deals d ON d.id = dd.deal_id
     WHERE d.stage_key = 'won'`,
    [campaignId]
  );
  return {
    campaign_id: campaignId,
    submissions: n(counts?.submissions),
    contacts_linked: n(counts?.contacts_linked),
    deals_created: n(counts?.deals_created),
    deals_won_value_cents: n(won?.won_value_cents),
  };
}

export async function campaignExists(id: string): Promise<boolean> {
  const row = await qOne('SELECT id FROM campaigns WHERE id = $1', [id]);
  return row !== null;
}

export async function stageExists(key: string): Promise<boolean> {
  const row = await qOne('SELECT key FROM deal_stages WHERE key = $1', [key]);
  return row !== null;
}

export async function sequenceExists(id: string): Promise<boolean> {
  const row = await qOne('SELECT id FROM sequences WHERE id = $1', [id]);
  return row !== null;
}

export async function getFormWithFields(formId: string): Promise<{
  form: Record<string, unknown> | null;
  fields: IntakeFieldRow[];
}> {
  const form = await qOne(
    `SELECT id, campaign_id, name, description, create_deal, deal_stage_key,
            note_sequence_id, created_at FROM intake_forms WHERE id = $1`,
    [formId]
  );
  if (!form) return { form: null, fields: [] };
  const fields = await q<IntakeFieldRow>(
    `SELECT id, form_id, label, field_type, required, sort_order,
            condition_field_id, condition_value
     FROM intake_form_fields WHERE form_id = $1
     ORDER BY sort_order ASC, created_at ASC`,
    [formId]
  );
  return { form, fields };
}
