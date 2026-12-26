// OfficeForge O1 schema + seed. Fake test data only.
export const SCHEMA_SQL = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT,
  website TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES companies(id),
  display_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS external_id_map (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  office_kind TEXT NOT NULL,
  office_id UUID,
  external_system TEXT NOT NULL,
  external_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (office_kind, external_system, external_id)
);
CREATE TABLE IF NOT EXISTS sync_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  direction TEXT NOT NULL,
  kind TEXT NOT NULL,
  external_id TEXT,
  status TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Sync hardening (2026-11-04). Additive only — these ALTERs are safe on
-- databases created before this pass (IF NOT EXISTS), and demo-setup runs
-- SCHEMA_SQL on every run, so upgraded databases gain them too.
-- payload: the full push body, stored on the 'received' row so an
-- on-demand retry can replay the matching step without the peer resending.
-- attempt_count: 1 for the original push, +1 per retry; cap 5 PER
-- RECEIVED sync_log ROW (see /api/sync/retry) — re-pushing the same
-- external_id + kind creates a new received row with a fresh allowance,
-- so the cap is per entry, not per external record. last_error:
-- unmatched details from the latest retry,
-- NULL when the latest retry matched. next_retry_at: earliest timestamp a
-- non-forced retry is accepted (backoff, not a timer — no scheduler).
ALTER TABLE sync_log ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE sync_log ADD COLUMN IF NOT EXISTS attempt_count INT NOT NULL DEFAULT 1;
ALTER TABLE sync_log ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE sync_log ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;
-- Sync fix (2026-11-04, QA S-1): monotonic ordering for sync_log.
-- uuidv4 ids are random, so (created_at, id) is NOT a valid "later row"
-- tiebreaker when two rows share a created_at — reconciliation falsely
-- listed an entry as failed when its matched row's uuid sorted lower.
-- seq is assigned in insertion order and is the ordering used by
-- reconciliation's failed-entry comparison and retry's latest-row
-- lookups. Backfill assigns pre-seq rows in (created_at, heap order):
-- outcome rows are append-only, so heap (ctid) order IS insertion order
-- for them, unlike random uuids — a (created_at, id) backfill would
-- reproduce the original tie bug for legacy tied rows. Received rows
-- that were retried have moved in the heap, so their backfilled seq is
-- approximate; the pristine seed carries no sync_log rows, so backfill
-- is a no-op there, and every row created after seq exists is strictly
-- ordered regardless.
CREATE SEQUENCE IF NOT EXISTS sync_log_seq;
ALTER TABLE sync_log ADD COLUMN IF NOT EXISTS seq BIGINT;
UPDATE sync_log SET seq = sub.rn
FROM (SELECT ctid, ROW_NUMBER() OVER (ORDER BY created_at, ctid) AS rn
      FROM sync_log WHERE seq IS NULL) sub
WHERE sync_log.ctid = sub.ctid;
ALTER TABLE sync_log ALTER COLUMN seq SET DEFAULT nextval('sync_log_seq');
-- Fresh-DB fix: setval(seq, 0) is out of range on an empty sync_log, which
-- made SCHEMA_SQL (and so /api/demo-setup) fail on a brand-new database.
-- Empty table => setval(1, false) so the next value is 1.
SELECT setval('sync_log_seq', COALESCE((SELECT MAX(seq) FROM sync_log), 1), (SELECT MAX(seq) FROM sync_log) IS NOT NULL);
ALTER TABLE sync_log ALTER COLUMN seq SET NOT NULL;
-- Webhook outbox (sync hardening, 2026-11-04). OfficeForge's contract
-- promises webhooks (contact.created/updated, deal.stage_changed,
-- ticket.created) but NO delivery mechanism existed before this pass — the
-- emissions were never implemented, only named in comments. This table is
-- the honest first step: ticket.created (the one this pass implements)
-- writes a 'recorded' row here. No real external send happens — the peer
-- demo is not connected — so status stays 'recorded' until a delivery
-- mechanism is built. contact.created/updated and deal.stage_changed
-- remain unimplemented (see watch items), not silently claimed.
CREATE TABLE IF NOT EXISTS webhook_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event TEXT NOT NULL,
  entity_kind TEXT NOT NULL,
  entity_id UUID,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'recorded',
  attempt_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS webhook_outbox_event_idx ON webhook_outbox (event, created_at);
-- Delivery worker (2026-11-15). Additive columns so an upgraded database
-- can drain the outbox. Delivery itself stays OFF until the explicit
-- OFFICE_WEBHOOK_DELIVERY flag, URL, and signing secret are all set, and
-- someone POSTs /api/webhooks/deliver. Status values: recorded (never
-- attempted), failed (retryable, next_retry_at is the earliest retry),
-- delivered, dead (attempt cap reached). No scheduler — retries are
-- on-demand, same pattern as /api/sync/retry.
ALTER TABLE webhook_outbox ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE webhook_outbox ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;
ALTER TABLE webhook_outbox ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS webhook_outbox_drain_idx
  ON webhook_outbox (status, next_retry_at);
-- O2: deals pipeline. Stage definitions live here as data (not hardcoded
-- enums in multiple places), so stages can change without code changes.
-- SOW v2 constraint: this is one pipeline only, not a universal object
-- engine or workflow engine.
CREATE TABLE IF NOT EXISTS deal_stages (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  probability INT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS deals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  company_id UUID REFERENCES companies(id),
  contact_id UUID REFERENCES contacts(id),
  stage_key TEXT NOT NULL DEFAULT 'new' REFERENCES deal_stages(key),
  amount_cents BIGINT,
  lost_reason TEXT,
  external_system TEXT,
  external_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One deal per external record. Partial so a NULL external_id never
-- collides (a deal with no external id can always be created). IF NOT
-- EXISTS keeps upgrades working on databases created before this index.
CREATE UNIQUE INDEX IF NOT EXISTS deals_external_unique
  ON deals (external_system, external_id) WHERE external_id IS NOT NULL;
-- O3: boards. Each board OWNS its columns (board_columns), so boards over
-- jobs do not reuse deal_stages (the carried watch item from O2: deal_stages
-- is deal-specific). Items carry a GENERIC source shape — source_type
-- 'job'|'deal' plus a source_id — never a job-only schema, so other
-- verticals can hang items off the same tables later (SOW v2 design
-- constraint: generic where free, no universal object engine built).
-- column_key is a composite FK into the owning board's columns, so an item
-- can never sit in a column its board does not have.
CREATE TABLE IF NOT EXISTS boards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS board_columns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  UNIQUE (board_id, key)
);
CREATE TABLE IF NOT EXISTS board_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id UUID NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  source_type TEXT CHECK (source_type IS NULL OR source_type IN ('job', 'deal')),
  source_id TEXT,
  column_key TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  due_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (board_id, column_key) REFERENCES board_columns(board_id, key)
);
CREATE INDEX IF NOT EXISTS board_items_board_column_idx
  ON board_items (board_id, column_key, position);
-- O4: tickets. Stage definitions live here as data (same pattern as
-- deal_stages), so stages change without code changes. Assignment is an FK
-- to contacts (CRM ownership: the assignee is a contact, not a free-text
-- name), so assignees stay consistent with the CRM. SLA is a due
-- timestamp only — overdue is COMPUTED (open stage + sla_due_at in the
-- past), never stored, so v0 needs no background job. SOW v2 constraint:
-- this is one pipeline only, not a universal object/workflow engine.
CREATE TABLE IF NOT EXISTS ticket_stages (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  sort_order INT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  company_id UUID REFERENCES companies(id),
  contact_id UUID REFERENCES contacts(id),
  assignee_id UUID REFERENCES contacts(id),
  stage_key TEXT NOT NULL DEFAULT 'new' REFERENCES ticket_stages(key),
  priority TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  sla_due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tickets_stage_idx ON tickets (stage_key);
CREATE INDEX IF NOT EXISTS tickets_assignee_idx ON tickets (assignee_id);
-- O4 board integration (carried O3 watch item): tickets can be board
-- items. The old CHECK ('job','deal') survives CREATE TABLE IF NOT EXISTS
-- on upgraded databases, so drop any source_type CHECK on board_items and
-- re-add it with 'ticket' included. The loop (not a hardcoded constraint
-- name) survives any Postgres auto-naming. No ticket->board auto-mirroring
-- is built here — that stays deferred.
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'board_items'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%source_type%' LOOP
    EXECUTE 'ALTER TABLE board_items DROP CONSTRAINT ' || quote_ident(c.conname);
  END LOOP;
  ALTER TABLE board_items ADD CONSTRAINT board_items_source_type_check
    CHECK (source_type IS NULL OR source_type IN ('job', 'deal', 'ticket'));
EXCEPTION WHEN undefined_table THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS board_items_source_idx
  ON board_items (source_type, source_id);
-- O5: sequences. Steps are DATA rows (channel stored as a text value, not
-- a code enum), so new channels/steps need no code change. Exit conditions
-- live on steps: NULL = sequence default (reply or booking exits);
-- 'reply' | 'booking' | 'reply_or_booking' | 'none'. Enrollment status
-- is COMPUTED at read time (lib/sequences.ts ENROLLMENT_SELECT, same
-- pattern as O4 computed overdue): no background job, no scheduler, no
-- LLM. A step execution is a dry-run LOG row only — v0 never sends a
-- real message. SOW v2 constraint: this is the ONE automation path
-- (O5 sequences + sync webhooks); no second automation system, no
-- visual workflow builder, no universal workflow engine.
CREATE TABLE IF NOT EXISTS sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sequence_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_id UUID NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  step_order INT NOT NULL DEFAULT 0,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'text', 'call', 'task')),
  delay_days INT NOT NULL DEFAULT 0 CHECK (delay_days >= 0),
  template TEXT,
  exit_condition TEXT
    CHECK (exit_condition IS NULL OR exit_condition IN ('reply', 'booking', 'reply_or_booking', 'none')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sequence_steps_sequence_idx
  ON sequence_steps (sequence_id, step_order);
CREATE TABLE IF NOT EXISTS sequence_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sequence_id UUID NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id),
  deal_id UUID REFERENCES deals(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sequence_enrollments_sequence_idx
  ON sequence_enrollments (sequence_id);
CREATE INDEX IF NOT EXISTS sequence_enrollments_contact_idx
  ON sequence_enrollments (contact_id);
CREATE TABLE IF NOT EXISTS sequence_exit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id UUID NOT NULL REFERENCES sequence_enrollments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('reply', 'booking')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sequence_step_progress (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id UUID NOT NULL REFERENCES sequence_enrollments(id) ON DELETE CASCADE,
  step_id UUID NOT NULL REFERENCES sequence_steps(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'done', 'skipped')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (enrollment_id, step_id)
);
CREATE TABLE IF NOT EXISTS sequence_step_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id UUID NOT NULL REFERENCES sequence_enrollments(id) ON DELETE CASCADE,
  step_id UUID NOT NULL REFERENCES sequence_steps(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  preview_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- O7: marketing + campaigns. Channel and status are free TEXT, not
-- CHECK enums, so other verticals are never blocked by a hardcoded
-- vocabulary (SOW v2: generic where free). Attribution source key is a
-- plain text key the business uses to tag where a lead came from.
-- Forms are the public intake shape: fields are DATA rows, and the
-- conditional-visibility rule is two columns (condition_field_id +
-- condition_value), evaluated client-side on submit and re-checked
-- server-side for requiredness. That is form logic, NOT a workflow
-- engine: nothing here schedules, triggers, or sends anything. The
-- routing rule is two columns too (create_deal + deal_stage_key, reusing
-- deal_stages — never a second pipeline) plus an optional noted
-- sequence (note_sequence_id): a note only, never executed, so the ONE
-- automation path (O5 sequences + sync webhooks) stays the only one.
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  channel TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  start_date DATE,
  end_date DATE,
  budget_cents BIGINT CHECK (budget_cents IS NULL OR budget_cents >= 0),
  attribution_source_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS intake_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  create_deal BOOLEAN NOT NULL DEFAULT false,
  deal_stage_key TEXT REFERENCES deal_stages(key),
  note_sequence_id UUID REFERENCES sequences(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS intake_form_fields (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES intake_forms(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL DEFAULT 'text',
  required BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  condition_field_id UUID REFERENCES intake_form_fields(id) ON DELETE SET NULL,
  condition_value TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS intake_form_fields_form_idx
  ON intake_form_fields (form_id, sort_order);
-- One submission row per (form, normalized email): a repeat submission
-- from the same email UPDATES this row (and re-links) instead of
-- creating a duplicate contact. NULL email never collides, so
-- email-less submissions each get their own row. Attribution counts
-- are computed at read time from these rows (lib/marketing.ts), never
-- stored — same pattern as O6.
CREATE TABLE IF NOT EXISTS form_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES intake_forms(id) ON DELETE CASCADE,
  normalized_email TEXT,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES deals(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS form_submissions_form_email_unique
  ON form_submissions (form_id, normalized_email) WHERE normalized_email IS NOT NULL;
CREATE TABLE IF NOT EXISTS form_submission_values (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES form_submissions(id) ON DELETE CASCADE,
  field_id UUID NOT NULL REFERENCES intake_form_fields(id) ON DELETE CASCADE,
  value TEXT NOT NULL DEFAULT '',
  UNIQUE (submission_id, field_id)
);
-- O7 attribution columns on O1/O2 records — the one O1/O2 touch in this
-- pass, and only additive nullable columns (no O1/O2 behavior changes):
-- last-touch attribution, overwritten by the most recent form submission
-- that linked the record. Stable per-campaign counts come from
-- form_submissions (lib/marketing.ts), not from these columns.
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS attribution_campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS attribution_source_key TEXT;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS attribution_campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS attribution_source_key TEXT;
CREATE INDEX IF NOT EXISTS contacts_email_lower_idx ON contacts (lower(email));
-- Activities (2026-11-15): a CRM timeline of notes, tasks, calls, and
-- meetings. At least one association (contact, company, deal, or ticket)
-- is required so a row always hangs off a CRM record. Task overdue is
-- COMPUTED at read time (open + due_at in the past), never stored — no
-- background job. Nothing here sends email or SMS. SOW v2: this is
-- record-keeping, not a second automation path.
CREATE TABLE IF NOT EXISTS activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('note', 'task', 'call', 'meeting')),
  title TEXT,
  body TEXT,
  status TEXT CHECK (status IS NULL OR status IN ('open', 'done')),
  due_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  company_id UUID REFERENCES companies(id) ON DELETE SET NULL,
  deal_id UUID REFERENCES deals(id) ON DELETE SET NULL,
  ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
  assignee_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT activities_has_association CHECK (
    contact_id IS NOT NULL OR company_id IS NOT NULL
    OR deal_id IS NOT NULL OR ticket_id IS NOT NULL
  ),
  CONSTRAINT activities_task_status CHECK (
    (kind = 'task' AND status IN ('open', 'done'))
    OR (kind <> 'task' AND status IS NULL AND due_at IS NULL AND completed_at IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS activities_created_idx ON activities (created_at DESC);
CREATE INDEX IF NOT EXISTS activities_contact_idx ON activities (contact_id);
CREATE INDEX IF NOT EXISTS activities_company_idx ON activities (company_id);
CREATE INDEX IF NOT EXISTS activities_deal_idx ON activities (deal_id);
CREATE INDEX IF NOT EXISTS activities_ticket_idx ON activities (ticket_id);
CREATE INDEX IF NOT EXISTS activities_task_open_idx ON activities (status) WHERE kind = 'task';
`;

// Deal-stage seed rows, run unconditionally by demo-setup on every run so
// an upgraded database (one seeded before stages existed, or with stages
// missing) always ends up with the full stage set. The companies-empty
// gate in demo-setup does NOT apply to this block.
export const DEAL_STAGES_SQL = `
INSERT INTO deal_stages (key, label, probability, sort_order) VALUES
  ('new', 'New', 10, 1),
  ('qualified', 'Qualified', 25, 2),
  ('proposal', 'Proposal', 50, 3),
  ('negotiation', 'Negotiation', 75, 4),
  ('won', 'Won', 100, 5),
  ('lost', 'Lost', 0, 6)
ON CONFLICT (key) DO NOTHING;
`;

// O3 board seed, run unconditionally by demo-setup on every run (same
// pattern as DEAL_STAGES_SQL) so an upgraded database seeded before O3
// always gains the demo board. Also appended to SEED_SQL below so a fresh
// local DB created by setup-local-db.sh gets it in one pass.
export const BOARD_SEED_SQL = `
INSERT INTO boards (id, name) VALUES
  ('dddddddd-0000-4000-8000-000000000001', 'Demo Operations Board')
ON CONFLICT (id) DO NOTHING;
INSERT INTO board_columns (id, board_id, key, label, sort_order) VALUES
  ('eeeeeeee-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'todo', 'To Do', 1),
  ('eeeeeeee-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000001', 'doing', 'Doing', 2),
  ('eeeeeeee-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000001', 'done', 'Done', 3)
ON CONFLICT (id) DO NOTHING;
INSERT INTO board_items (id, board_id, title, source_type, source_id, column_key, position, due_date) VALUES
  ('ffffffff-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'Driveway pour — Test Driveway Job', 'job', 'ff-job-001', 'doing', 0, '2026-11-10'),
  ('ffffffff-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000001', 'Patio install — Test Patio Project', 'deal', 'cccccccc-0000-4000-8000-000000000001', 'todo', 0, '2026-11-12'),
  ('ffffffff-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000001', 'Holding consult follow-up', 'deal', 'cccccccc-0000-4000-8000-000000000003', 'todo', 1, NULL),
  ('ffffffff-0000-4000-8000-000000000004', 'dddddddd-0000-4000-8000-000000000001', 'Site prep complete', 'job', 'ff-job-002', 'done', 0, '2026-11-02')
ON CONFLICT (id) DO NOTHING;
-- Seed/POST consistency (O3 QA fix): item POST creates a map row for ANY
-- sourced item, so the seed does the same -- deal items included -- instead
-- of only job items. The sync mirror's scope is unchanged (job-only); the
-- deal rows exist so a seeded deal item and a POST-created deal item
-- behave identically, and for future deal mirroring. A deal item's
-- source_id is its deal id.
INSERT INTO external_id_map (office_kind, external_system, external_id, office_id) VALUES
  ('board_item', 'fieldforge', 'ff-job-001', 'ffffffff-0000-4000-8000-000000000001'),
  ('board_item', 'fieldforge', 'ff-job-002', 'ffffffff-0000-4000-8000-000000000004'),
  ('board_item', 'fieldforge', 'cccccccc-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000002'),
  ('board_item', 'fieldforge', 'cccccccc-0000-4000-8000-000000000003', 'ffffffff-0000-4000-8000-000000000003')
ON CONFLICT (office_kind, external_system, external_id) DO NOTHING;
`;

// O4 ticket stages + seed, run unconditionally by demo-setup on every run
// (same pattern as DEAL_STAGES_SQL / BOARD_SEED_SQL) so an upgraded
// database seeded before O4 always gains the ticket stage set + demo
// tickets. Also appended to SEED_SQL below so a fresh local DB created by
// setup-local-db.sh gets them in one pass. SLA timestamps are fixed: the
// 'new' ticket's SLA (2026-11-01) is in the past relative to the pass
// date, so it reads overdue while open; the 'resolved' ticket's SLA is
// also past but must NOT read overdue (closed stages are excluded).
export const TICKET_STAGES_SQL = `
INSERT INTO ticket_stages (key, label, sort_order) VALUES
  ('new', 'New', 1),
  ('in_progress', 'In Progress', 2),
  ('waiting', 'Waiting', 3),
  ('resolved', 'Resolved', 4),
  ('closed', 'Closed', 5)
ON CONFLICT (key) DO NOTHING;
`;

export const TICKET_SEED_SQL = `
INSERT INTO tickets (id, title, description, company_id, contact_id, assignee_id, stage_key, priority, sla_due_at) VALUES
  ('99999999-0000-4000-8000-000000000001', 'Driveway crack repair request', 'Customer reports cracking near the apron; needs an onsite look.', 'aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'new', 'high', '2026-11-01T12:00:00Z'),
  ('99999999-0000-4000-8000-000000000002', 'Patio sealer touch-up', 'Touch up sealer on the patio edge before the weekend.', 'aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', 'in_progress', 'medium', '2026-11-20T12:00:00Z'),
  ('99999999-0000-4000-8000-000000000003', 'Gate latch sticking', 'Waiting on the customer to confirm access for the latch fix.', 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', NULL, 'waiting', 'low', NULL),
  ('99999999-0000-4000-8000-000000000004', 'Completed consult callback', 'Callback done; customer satisfied, ticket resolved.', 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', 'bbbbbbbb-0000-4000-8000-000000000003', 'resolved', 'medium', '2026-11-01T12:00:00Z')
ON CONFLICT (id) DO NOTHING;
`;

// O5 sequence seed, run unconditionally by demo-setup on every run
// (same pattern as TICKET_SEED_SQL) so an upgraded database seeded before
// O5 always gains the demo sequences + enrollments. Also appended to
// SEED_SQL below so a fresh local DB gets them in one pass. Enrollment
// states are deliberately varied: E1 active, E2 completed (all steps
// done), E3 exited via reply, E4 exited via booking. The execution row
// on E1 is a dry-run LOG only — no real message was sent.
export const SEQUENCE_SEED_SQL = `
INSERT INTO sequences (id, name, description) VALUES
  ('11111111-0000-4000-8000-000000000001', 'New lead follow-up', 'First-touch cadence for a fresh lead: intro, check-in, call.'),
  ('11111111-0000-4000-8000-000000000002', 'Post-proposal nudge', 'Follow-up after a proposal goes out; stops on reply or booking.')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_steps (id, sequence_id, step_order, channel, delay_days, template, exit_condition) VALUES
  ('22222222-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 0, 'email', 0, 'Hi — thanks for reaching out. We would love to help with your project; reply and we will set up a free onsite quote.', NULL),
  ('22222222-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000001', 1, 'text', 2, 'Quick check-in: did you get our intro note? Happy to answer anything about the project.', NULL),
  ('22222222-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000001', 2, 'call', 5, 'Follow-up call: walk the project scope and offer a quote time.', NULL),
  ('22222222-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000002', 0, 'email', 0, 'Your proposal is ready — here is what is included and the next step to book.', 'reply_or_booking'),
  ('22222222-0000-4000-8000-000000000005', '11111111-0000-4000-8000-000000000002', 1, 'task', 3, 'Call to review the proposal together and answer questions.', 'booking'),
  ('22222222-0000-4000-8000-000000000006', '11111111-0000-4000-8000-000000000002', 2, 'email', 7, 'Closing the loop: the proposal stays open — reply any time and we will pick it back up.', NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_enrollments (id, sequence_id, contact_id, deal_id, created_at) VALUES
  ('33333333-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', NULL, '2026-11-01T10:00:00Z'),
  ('33333333-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', NULL, '2026-11-01T10:00:00Z'),
  ('33333333-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', NULL, '2026-11-01T10:00:00Z'),
  ('33333333-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', '2026-11-01T10:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_step_progress (id, enrollment_id, step_id, status, completed_at) VALUES
  ('55555555-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000001', 'done', '2026-11-02T10:00:00Z'),
  ('55555555-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000002', 'done', '2026-11-03T10:00:00Z'),
  ('55555555-0000-4000-8000-000000000003', '33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000003', 'done', '2026-11-03T11:00:00Z'),
  ('55555555-0000-4000-8000-000000000004', '33333333-0000-4000-8000-000000000003', '22222222-0000-4000-8000-000000000004', 'done', '2026-11-02T09:00:00Z'),
  ('55555555-0000-4000-8000-000000000005', '33333333-0000-4000-8000-000000000004', '22222222-0000-4000-8000-000000000004', 'done', '2026-11-02T09:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_exit_events (id, enrollment_id, kind, note, created_at) VALUES
  ('44444444-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000003', 'reply', 'Replied: yes, let us talk through the proposal.', '2026-11-03T10:00:00Z'),
  ('44444444-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000004', 'booking', 'Booked an onsite consult for the patio project.', '2026-11-03T10:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_step_executions (id, enrollment_id, step_id, channel, preview_text) VALUES
  ('66666666-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000001', '22222222-0000-4000-8000-000000000001', 'email', 'Hi — thanks for reaching out. We would love to help with your project; reply and we will set up a free onsite quote.')
ON CONFLICT (id) DO NOTHING;
`;

// O7 marketing seed, run unconditionally by demo-setup on every run
// (same pattern as SEQUENCE_SEED_SQL) so an upgraded database seeded
// before O7 always gains the demo campaigns + forms. Also appended to
// SEED_SQL below so a fresh local DB gets them in one pass. Runs AFTER
// the companies/contacts/deals seed: submissions link contacts and a
// deal, so those rows must exist first. All timestamps are EXPLICIT
// (O6 seed-timestamp lesson: never let a computed duration depend on
// seed-run time). The won deal below represents a form-created deal
// that later moved to Won — routing creates deals at the form's stage
// ('new' here), and the deal's later stage move is what the attribution
// "won value" figure measures.
export const MARKETING_SEED_SQL = `
INSERT INTO campaigns (id, name, channel, status, start_date, end_date, budget_cents, attribution_source_key) VALUES
  ('77777777-0000-4000-8000-000000000001', 'Gulfport patio leads', 'website', 'active', '2026-11-01', NULL, 500000, 'website-patio'),
  ('77777777-0000-4000-8000-000000000002', 'Driveway mailer', 'direct mail', 'active', '2026-10-15', '2026-11-30', NULL, 'mailer-driveway')
ON CONFLICT (id) DO NOTHING;
INSERT INTO intake_forms (id, campaign_id, name, description, create_deal, deal_stage_key, note_sequence_id) VALUES
  ('88888888-0000-4000-8000-000000000001', '77777777-0000-4000-8000-000000000001', 'Patio quote request', 'Demo intake for patio quotes. No real message is ever sent.', true, 'new', NULL),
  ('88888888-0000-4000-8000-000000000002', '77777777-0000-4000-8000-000000000002', 'Driveway consult request', 'Demo intake for driveway consults. No real message is ever sent.', false, NULL, NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO intake_form_fields (id, form_id, label, field_type, required, sort_order, condition_field_id, condition_value) VALUES
  ('12121212-0000-4000-8000-000000000001', '88888888-0000-4000-8000-000000000001', 'Name', 'text', true, 0, NULL, NULL),
  ('12121212-0000-4000-8000-000000000002', '88888888-0000-4000-8000-000000000001', 'Email', 'email', true, 1, NULL, NULL),
  ('12121212-0000-4000-8000-000000000003', '88888888-0000-4000-8000-000000000001', 'Phone', 'phone', false, 2, NULL, NULL),
  ('12121212-0000-4000-8000-000000000004', '88888888-0000-4000-8000-000000000001', 'Project type', 'text', true, 3, NULL, NULL),
  ('12121212-0000-4000-8000-000000000005', '88888888-0000-4000-8000-000000000001', 'Project details', 'textarea', true, 4, '12121212-0000-4000-8000-000000000004', 'other'),
  ('12121212-0000-4000-8000-000000000006', '88888888-0000-4000-8000-000000000002', 'Name', 'text', true, 0, NULL, NULL),
  ('12121212-0000-4000-8000-000000000007', '88888888-0000-4000-8000-000000000002', 'Email', 'email', false, 1, NULL, NULL),
  ('12121212-0000-4000-8000-000000000008', '88888888-0000-4000-8000-000000000002', 'Phone', 'phone', false, 2, NULL, NULL)
ON CONFLICT (id) DO NOTHING;
-- Marketing-linked contacts: attribution columns are last-touch (see
-- SCHEMA_SQL comment). Existing O1 seed contacts keep NULL attribution.
INSERT INTO contacts (id, company_id, display_name, email, phone, attribution_campaign_id, attribution_source_key) VALUES
  ('15151515-0000-4000-8000-000000000001', NULL, 'Patio Lead One', 'patio-lead@example.com', '555-010-3001', '77777777-0000-4000-8000-000000000001', 'website-patio'),
  ('15151515-0000-4000-8000-000000000002', NULL, 'Driveway Lead One', 'driveway-lead@example.com', '555-010-3002', '77777777-0000-4000-8000-000000000002', 'mailer-driveway')
ON CONFLICT (id) DO NOTHING;
-- The patio deal was created by the form at stage 'new' and later moved
-- to 'won' at 1250000 cents, so campaign attribution shows a won value.
INSERT INTO deals (id, name, company_id, contact_id, stage_key, amount_cents, attribution_campaign_id, attribution_source_key) VALUES
  ('14141414-0000-4000-8000-000000000001', 'Patio quote request — Patio Lead One', NULL, '15151515-0000-4000-8000-000000000001', 'won', 1250000, '77777777-0000-4000-8000-000000000001', 'website-patio')
ON CONFLICT (id) DO NOTHING;
INSERT INTO form_submissions (id, form_id, normalized_email, contact_id, deal_id, submitted_at, created_at) VALUES
  ('13131313-0000-4000-8000-000000000001', '88888888-0000-4000-8000-000000000001', 'patio-lead@example.com', '15151515-0000-4000-8000-000000000001', '14141414-0000-4000-8000-000000000001', '2026-11-02T10:00:00Z', '2026-11-02T10:00:00Z'),
  ('13131313-0000-4000-8000-000000000002', '88888888-0000-4000-8000-000000000002', 'driveway-lead@example.com', '15151515-0000-4000-8000-000000000002', NULL, '2026-11-03T09:00:00Z', '2026-11-03T09:00:00Z'),
  ('13131313-0000-4000-8000-000000000003', '88888888-0000-4000-8000-000000000002', NULL, NULL, NULL, '2026-11-03T10:00:00Z', '2026-11-03T10:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO form_submission_values (id, submission_id, field_id, value) VALUES
  ('16161616-0000-4000-8000-000000000001', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000001', 'Patio Lead One'),
  ('16161616-0000-4000-8000-000000000002', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000002', 'patio-lead@example.com'),
  ('16161616-0000-4000-8000-000000000003', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000003', '555-010-3001'),
  ('16161616-0000-4000-8000-000000000004', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000004', 'other'),
  ('16161616-0000-4000-8000-000000000005', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000005', 'Curved edge with fire pit'),
  ('16161616-0000-4000-8000-000000000006', '13131313-0000-4000-8000-000000000002', '12121212-0000-4000-8000-000000000006', 'Driveway Lead One'),
  ('16161616-0000-4000-8000-000000000007', '13131313-0000-4000-8000-000000000002', '12121212-0000-4000-8000-000000000007', 'driveway-lead@example.com'),
  ('16161616-0000-4000-8000-000000000008', '13131313-0000-4000-8000-000000000002', '12121212-0000-4000-8000-000000000008', '555-010-3002'),
  ('16161616-0000-4000-8000-000000000009', '13131313-0000-4000-8000-000000000003', '12121212-0000-4000-8000-000000000006', 'Walk-in Caller')
ON CONFLICT (id) DO NOTHING;
`;


// Activities seed, same unconditional pattern as TICKET_SEED_SQL — but
// AFTER contacts/companies/deals/tickets: activities carry those FKs, so
// on a fresh database this must run after SEED_SQL / TICKET_SEED_SQL
// populate them (on an upgraded database it is a no-op for existing ids).
// Also appended to SEED_SQL below so a fresh local DB gets them in one pass.
// The overdue demo task uses a due date in the past (2026-11-01) so it
// reads overdue while open; the completed task's due date is also past
// but must NOT read overdue (done tasks are excluded).
export const ACTIVITY_SEED_SQL = `
INSERT INTO activities (id, kind, title, body, status, due_at, completed_at, contact_id, company_id, deal_id, ticket_id, assignee_id, created_at) VALUES
  ('18181818-0000-4000-8000-000000000001', 'note', 'Voicemail', 'Left a voicemail about the patio quote; customer will call back after work.', NULL, NULL, NULL, 'bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', NULL, NULL, '2026-11-03T14:00:00Z'),
  ('18181818-0000-4000-8000-000000000002', 'task', 'Inspect driveway crack', 'Schedule an onsite look before quoting the repair.', 'open', '2026-11-01T12:00:00Z', NULL, 'bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', NULL, '99999999-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', '2026-11-03T15:00:00Z'),
  ('18181818-0000-4000-8000-000000000003', 'task', 'Call back about sealer', 'Confirm the weekend window for the patio sealer touch-up.', 'open', '2026-12-01T16:00:00Z', NULL, 'bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', NULL, '99999999-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', '2026-11-04T09:00:00Z'),
  ('18181818-0000-4000-8000-000000000004', 'task', 'Send patio proposal follow-up', 'Proposal already delivered; this follow-up is done.', 'done', '2026-11-01T12:00:00Z', '2026-11-02T17:00:00Z', 'bbbbbbbb-0000-4000-8000-000000000001', NULL, 'cccccccc-0000-4000-8000-000000000001', NULL, 'bbbbbbbb-0000-4000-8000-000000000001', '2026-11-01T10:00:00Z'),
  ('18181818-0000-4000-8000-000000000005', 'call', 'Holding consult call', 'Walked through the consult request; waiting on access confirmation for the gate latch.', NULL, NULL, NULL, 'bbbbbbbb-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000003', '99999999-0000-4000-8000-000000000003', NULL, '2026-11-03T16:30:00Z')
ON CONFLICT (id) DO NOTHING;
`;

export const SEED_SQL = `
INSERT INTO companies (id, name, phone, website) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Gulf Coast Test Co', '555-010-1000', 'https://example.com'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Bayou Test Holdings', '555-010-2000', NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO contacts (id, company_id, display_name, email, phone) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Test Office One', 'one@example.com', '555-010-1001'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Test Office Two', 'two@example.com', '555-010-1002'),
  ('bbbbbbbb-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000002', 'Test Office Three', 'three@example.com', '555-010-2001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO deal_stages (key, label, probability, sort_order) VALUES
  ('new', 'New', 10, 1),
  ('qualified', 'Qualified', 25, 2),
  ('proposal', 'Proposal', 50, 3),
  ('negotiation', 'Negotiation', 75, 4),
  ('won', 'Won', 100, 5),
  ('lost', 'Lost', 0, 6)
ON CONFLICT (key) DO NOTHING;
INSERT INTO deals (id, name, company_id, contact_id, stage_key, amount_cents, external_system, external_id) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'Test Patio Project', 'aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'proposal', 1250000, 'fieldforge', 'ff-estimate-001'),
  ('cccccccc-0000-4000-8000-000000000002', 'Test Driveway Job', 'aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'qualified', 850000, NULL, NULL),
  ('cccccccc-0000-4000-8000-000000000003', 'Test Holding Consult', 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', 'new', NULL, NULL, NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO boards (id, name) VALUES
  ('dddddddd-0000-4000-8000-000000000001', 'Demo Operations Board')
ON CONFLICT (id) DO NOTHING;
INSERT INTO board_columns (id, board_id, key, label, sort_order) VALUES
  ('eeeeeeee-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'todo', 'To Do', 1),
  ('eeeeeeee-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000001', 'doing', 'Doing', 2),
  ('eeeeeeee-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000001', 'done', 'Done', 3)
ON CONFLICT (id) DO NOTHING;
INSERT INTO board_items (id, board_id, title, source_type, source_id, column_key, position, due_date) VALUES
  ('ffffffff-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'Driveway pour — Test Driveway Job', 'job', 'ff-job-001', 'doing', 0, '2026-11-10'),
  ('ffffffff-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000001', 'Patio install — Test Patio Project', 'deal', 'cccccccc-0000-4000-8000-000000000001', 'todo', 0, '2026-11-12'),
  ('ffffffff-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000001', 'Holding consult follow-up', 'deal', 'cccccccc-0000-4000-8000-000000000003', 'todo', 1, NULL),
  ('ffffffff-0000-4000-8000-000000000004', 'dddddddd-0000-4000-8000-000000000001', 'Site prep complete', 'job', 'ff-job-002', 'done', 0, '2026-11-02')
ON CONFLICT (id) DO NOTHING;
-- Seed/POST consistency (O3 QA fix): item POST creates a map row for ANY
-- sourced item, so the seed does the same -- deal items included -- instead
-- of only job items. The sync mirror's scope is unchanged (job-only); the
-- deal rows exist so a seeded deal item and a POST-created deal item
-- behave identically, and for future deal mirroring. A deal item's
-- source_id is its deal id.
INSERT INTO external_id_map (office_kind, external_system, external_id, office_id) VALUES
  ('board_item', 'fieldforge', 'ff-job-001', 'ffffffff-0000-4000-8000-000000000001'),
  ('board_item', 'fieldforge', 'ff-job-002', 'ffffffff-0000-4000-8000-000000000004'),
  ('board_item', 'fieldforge', 'cccccccc-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000002'),
  ('board_item', 'fieldforge', 'cccccccc-0000-4000-8000-000000000003', 'ffffffff-0000-4000-8000-000000000003')
ON CONFLICT (office_kind, external_system, external_id) DO NOTHING;
-- O4 ticket seed for a fresh DB (same rows as TICKET_SEED_SQL above).
-- ticket_stages rows are inserted here too so a fresh local DB has the
-- stage set before the tickets that reference it.
INSERT INTO ticket_stages (key, label, sort_order) VALUES
  ('new', 'New', 1),
  ('in_progress', 'In Progress', 2),
  ('waiting', 'Waiting', 3),
  ('resolved', 'Resolved', 4),
  ('closed', 'Closed', 5)
ON CONFLICT (key) DO NOTHING;
INSERT INTO tickets (id, title, description, company_id, contact_id, assignee_id, stage_key, priority, sla_due_at) VALUES
  ('99999999-0000-4000-8000-000000000001', 'Driveway crack repair request', 'Customer reports cracking near the apron; needs an onsite look.', 'aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'new', 'high', '2026-11-01T12:00:00Z'),
  ('99999999-0000-4000-8000-000000000002', 'Patio sealer touch-up', 'Touch up sealer on the patio edge before the weekend.', 'aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', 'in_progress', 'medium', '2026-11-20T12:00:00Z'),
  ('99999999-0000-4000-8000-000000000003', 'Gate latch sticking', 'Waiting on the customer to confirm access for the latch fix.', 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', NULL, 'waiting', 'low', NULL),
  ('99999999-0000-4000-8000-000000000004', 'Completed consult callback', 'Callback done; customer satisfied, ticket resolved.', 'aaaaaaaa-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', 'bbbbbbbb-0000-4000-8000-000000000003', 'resolved', 'medium', '2026-11-01T12:00:00Z')
ON CONFLICT (id) DO NOTHING;
-- O5 sequence seed for a fresh DB (same rows as SEQUENCE_SEED_SQL above).
INSERT INTO sequences (id, name, description) VALUES
  ('11111111-0000-4000-8000-000000000001', 'New lead follow-up', 'First-touch cadence for a fresh lead: intro, check-in, call.'),
  ('11111111-0000-4000-8000-000000000002', 'Post-proposal nudge', 'Follow-up after a proposal goes out; stops on reply or booking.')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_steps (id, sequence_id, step_order, channel, delay_days, template, exit_condition) VALUES
  ('22222222-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 0, 'email', 0, 'Hi — thanks for reaching out. We would love to help with your project; reply and we will set up a free onsite quote.', NULL),
  ('22222222-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000001', 1, 'text', 2, 'Quick check-in: did you get our intro note? Happy to answer anything about the project.', NULL),
  ('22222222-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000001', 2, 'call', 5, 'Follow-up call: walk the project scope and offer a quote time.', NULL),
  ('22222222-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000002', 0, 'email', 0, 'Your proposal is ready — here is what is included and the next step to book.', 'reply_or_booking'),
  ('22222222-0000-4000-8000-000000000005', '11111111-0000-4000-8000-000000000002', 1, 'task', 3, 'Call to review the proposal together and answer questions.', 'booking'),
  ('22222222-0000-4000-8000-000000000006', '11111111-0000-4000-8000-000000000002', 2, 'email', 7, 'Closing the loop: the proposal stays open — reply any time and we will pick it back up.', NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_enrollments (id, sequence_id, contact_id, deal_id, created_at) VALUES
  ('33333333-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', NULL, '2026-11-01T10:00:00Z'),
  ('33333333-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000002', NULL, '2026-11-01T10:00:00Z'),
  ('33333333-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000003', NULL, '2026-11-01T10:00:00Z'),
  ('33333333-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', '2026-11-01T10:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_step_progress (id, enrollment_id, step_id, status, completed_at) VALUES
  ('55555555-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000001', 'done', '2026-11-02T10:00:00Z'),
  ('55555555-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000002', 'done', '2026-11-03T10:00:00Z'),
  ('55555555-0000-4000-8000-000000000003', '33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000003', 'done', '2026-11-03T11:00:00Z'),
  ('55555555-0000-4000-8000-000000000004', '33333333-0000-4000-8000-000000000003', '22222222-0000-4000-8000-000000000004', 'done', '2026-11-02T09:00:00Z'),
  ('55555555-0000-4000-8000-000000000005', '33333333-0000-4000-8000-000000000004', '22222222-0000-4000-8000-000000000004', 'done', '2026-11-02T09:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_exit_events (id, enrollment_id, kind, note, created_at) VALUES
  ('44444444-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000003', 'reply', 'Replied: yes, let us talk through the proposal.', '2026-11-03T10:00:00Z'),
  ('44444444-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000004', 'booking', 'Booked an onsite consult for the patio project.', '2026-11-03T10:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO sequence_step_executions (id, enrollment_id, step_id, channel, preview_text) VALUES
  ('66666666-0000-4000-8000-000000000001', '33333333-0000-4000-8000-000000000001', '22222222-0000-4000-8000-000000000001', 'email', 'Hi — thanks for reaching out. We would love to help with your project; reply and we will set up a free onsite quote.')
ON CONFLICT (id) DO NOTHING;

-- O7 marketing seed for a fresh DB (same rows as MARKETING_SEED_SQL above).

INSERT INTO campaigns (id, name, channel, status, start_date, end_date, budget_cents, attribution_source_key) VALUES
  ('77777777-0000-4000-8000-000000000001', 'Gulfport patio leads', 'website', 'active', '2026-11-01', NULL, 500000, 'website-patio'),
  ('77777777-0000-4000-8000-000000000002', 'Driveway mailer', 'direct mail', 'active', '2026-10-15', '2026-11-30', NULL, 'mailer-driveway')
ON CONFLICT (id) DO NOTHING;
INSERT INTO intake_forms (id, campaign_id, name, description, create_deal, deal_stage_key, note_sequence_id) VALUES
  ('88888888-0000-4000-8000-000000000001', '77777777-0000-4000-8000-000000000001', 'Patio quote request', 'Demo intake for patio quotes. No real message is ever sent.', true, 'new', NULL),
  ('88888888-0000-4000-8000-000000000002', '77777777-0000-4000-8000-000000000002', 'Driveway consult request', 'Demo intake for driveway consults. No real message is ever sent.', false, NULL, NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO intake_form_fields (id, form_id, label, field_type, required, sort_order, condition_field_id, condition_value) VALUES
  ('12121212-0000-4000-8000-000000000001', '88888888-0000-4000-8000-000000000001', 'Name', 'text', true, 0, NULL, NULL),
  ('12121212-0000-4000-8000-000000000002', '88888888-0000-4000-8000-000000000001', 'Email', 'email', true, 1, NULL, NULL),
  ('12121212-0000-4000-8000-000000000003', '88888888-0000-4000-8000-000000000001', 'Phone', 'phone', false, 2, NULL, NULL),
  ('12121212-0000-4000-8000-000000000004', '88888888-0000-4000-8000-000000000001', 'Project type', 'text', true, 3, NULL, NULL),
  ('12121212-0000-4000-8000-000000000005', '88888888-0000-4000-8000-000000000001', 'Project details', 'textarea', true, 4, '12121212-0000-4000-8000-000000000004', 'other'),
  ('12121212-0000-4000-8000-000000000006', '88888888-0000-4000-8000-000000000002', 'Name', 'text', true, 0, NULL, NULL),
  ('12121212-0000-4000-8000-000000000007', '88888888-0000-4000-8000-000000000002', 'Email', 'email', false, 1, NULL, NULL),
  ('12121212-0000-4000-8000-000000000008', '88888888-0000-4000-8000-000000000002', 'Phone', 'phone', false, 2, NULL, NULL)
ON CONFLICT (id) DO NOTHING;
-- Marketing-linked contacts: attribution columns are last-touch (see
-- SCHEMA_SQL comment). Existing O1 seed contacts keep NULL attribution.
INSERT INTO contacts (id, company_id, display_name, email, phone, attribution_campaign_id, attribution_source_key) VALUES
  ('15151515-0000-4000-8000-000000000001', NULL, 'Patio Lead One', 'patio-lead@example.com', '555-010-3001', '77777777-0000-4000-8000-000000000001', 'website-patio'),
  ('15151515-0000-4000-8000-000000000002', NULL, 'Driveway Lead One', 'driveway-lead@example.com', '555-010-3002', '77777777-0000-4000-8000-000000000002', 'mailer-driveway')
ON CONFLICT (id) DO NOTHING;
-- The patio deal was created by the form at stage 'new' and later moved
-- to 'won' at 1250000 cents, so campaign attribution shows a won value.
INSERT INTO deals (id, name, company_id, contact_id, stage_key, amount_cents, attribution_campaign_id, attribution_source_key) VALUES
  ('14141414-0000-4000-8000-000000000001', 'Patio quote request — Patio Lead One', NULL, '15151515-0000-4000-8000-000000000001', 'won', 1250000, '77777777-0000-4000-8000-000000000001', 'website-patio')
ON CONFLICT (id) DO NOTHING;
INSERT INTO form_submissions (id, form_id, normalized_email, contact_id, deal_id, submitted_at, created_at) VALUES
  ('13131313-0000-4000-8000-000000000001', '88888888-0000-4000-8000-000000000001', 'patio-lead@example.com', '15151515-0000-4000-8000-000000000001', '14141414-0000-4000-8000-000000000001', '2026-11-02T10:00:00Z', '2026-11-02T10:00:00Z'),
  ('13131313-0000-4000-8000-000000000002', '88888888-0000-4000-8000-000000000002', 'driveway-lead@example.com', '15151515-0000-4000-8000-000000000002', NULL, '2026-11-03T09:00:00Z', '2026-11-03T09:00:00Z'),
  ('13131313-0000-4000-8000-000000000003', '88888888-0000-4000-8000-000000000002', NULL, NULL, NULL, '2026-11-03T10:00:00Z', '2026-11-03T10:00:00Z')
ON CONFLICT (id) DO NOTHING;
INSERT INTO form_submission_values (id, submission_id, field_id, value) VALUES
  ('16161616-0000-4000-8000-000000000001', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000001', 'Patio Lead One'),
  ('16161616-0000-4000-8000-000000000002', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000002', 'patio-lead@example.com'),
  ('16161616-0000-4000-8000-000000000003', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000003', '555-010-3001'),
  ('16161616-0000-4000-8000-000000000004', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000004', 'other'),
  ('16161616-0000-4000-8000-000000000005', '13131313-0000-4000-8000-000000000001', '12121212-0000-4000-8000-000000000005', 'Curved edge with fire pit'),
  ('16161616-0000-4000-8000-000000000006', '13131313-0000-4000-8000-000000000002', '12121212-0000-4000-8000-000000000006', 'Driveway Lead One'),
  ('16161616-0000-4000-8000-000000000007', '13131313-0000-4000-8000-000000000002', '12121212-0000-4000-8000-000000000007', 'driveway-lead@example.com'),
  ('16161616-0000-4000-8000-000000000008', '13131313-0000-4000-8000-000000000002', '12121212-0000-4000-8000-000000000008', '555-010-3002'),
  ('16161616-0000-4000-8000-000000000009', '13131313-0000-4000-8000-000000000003', '12121212-0000-4000-8000-000000000006', 'Walk-in Caller')
ON CONFLICT (id) DO NOTHING;
-- Activities seed for a fresh DB (same rows as ACTIVITY_SEED_SQL above).
INSERT INTO activities (id, kind, title, body, status, due_at, completed_at, contact_id, company_id, deal_id, ticket_id, assignee_id, created_at) VALUES
  ('18181818-0000-4000-8000-000000000001', 'note', 'Voicemail', 'Left a voicemail about the patio quote; customer will call back after work.', NULL, NULL, NULL, 'bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', NULL, NULL, '2026-11-03T14:00:00Z'),
  ('18181818-0000-4000-8000-000000000002', 'task', 'Inspect driveway crack', 'Schedule an onsite look before quoting the repair.', 'open', '2026-11-01T12:00:00Z', NULL, 'bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', NULL, '99999999-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', '2026-11-03T15:00:00Z'),
  ('18181818-0000-4000-8000-000000000003', 'task', 'Call back about sealer', 'Confirm the weekend window for the patio sealer touch-up.', 'open', '2026-12-01T16:00:00Z', NULL, 'bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', NULL, '99999999-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', '2026-11-04T09:00:00Z'),
  ('18181818-0000-4000-8000-000000000004', 'task', 'Send patio proposal follow-up', 'Proposal already delivered; this follow-up is done.', 'done', '2026-11-01T12:00:00Z', '2026-11-02T17:00:00Z', 'bbbbbbbb-0000-4000-8000-000000000001', NULL, 'cccccccc-0000-4000-8000-000000000001', NULL, 'bbbbbbbb-0000-4000-8000-000000000001', '2026-11-01T10:00:00Z'),
  ('18181818-0000-4000-8000-000000000005', 'call', 'Holding consult call', 'Walked through the consult request; waiting on access confirmation for the gate latch.', NULL, NULL, NULL, 'bbbbbbbb-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000003', '99999999-0000-4000-8000-000000000003', NULL, '2026-11-03T16:30:00Z')
ON CONFLICT (id) DO NOTHING;
`;
