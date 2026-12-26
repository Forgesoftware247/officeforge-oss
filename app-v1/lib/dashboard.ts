// Shared dashboard aggregates (O6). Lives here, not in a route file —
// Next.js route files may only export route handlers.
//
// Every figure is COMPUTED at read time from existing rows (same pattern
// as O4's computed is_overdue and O5's computed enrollment status): no
// aggregate is ever stored, so a widget can never drift from its source
// data. No new tables, no new seed rows, no background job, no scheduler.
// The homepage and GET /api/dashboard/summary share getDashboardSummary,
// so the UI and the API cannot drift either.
//
// SOW v2 constraints honored here:
// - Generic record shapes only: stages/columns are data rows, never
//   hardcoded vocabularies beyond the pipeline's terminal keys below.
// - One automation path only: nothing here schedules, sends, or executes
//   anything — it only reads.
// - Cross-module timings are INSTRUMENTATION for the later, SHELVED
//   organizational-intelligence layer (see ARCHITECTURE.md): plain
//   timestamp arithmetic, labeled as such, never a diagnosis ("conversion
//   is falling because…") and never a recommendation.
// - No HubSpot/Monday parity claim anywhere in this module or its UI copy.
// - No monthly revenue series: deals carry no revenue date dimension
//   (only created_at, which for seed rows is seed time), so inventing a
//   monthly series would be fabrication. The revenue widget instead
//   breaks won totals against open pipeline and lost deals — everything
//   the data actually supports — and says so.
import { q, qOne } from './db';
import { CLOSED_STAGES } from './tickets';
import { exitQualifiesSql } from './sequences';

// Pipeline terminal keys. Stage definitions live in deal_stages as data,
// but won/lost are the pipeline's terminal states: "open pipeline" means
// every stage except these two. If a future stage set renames them, this
// is the one place to update (same single-source pattern as tickets'
// CLOSED_STAGES).
export const WON_STAGE = 'won';
export const LOST_STAGE = 'lost';

const CLOSED_STAGES_SQL = CLOSED_STAGES.map((s) => `'${s}'`).join(', ');

// pg returns int8/numeric columns as strings; counts cast ::int arrive as
// numbers and ::float averages as numbers. Coerce defensively so the API
// contract is always JSON numbers, never numeric strings.
function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}
function nOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

export type PipelineStageRow = {
  stage_key: string;
  stage_label: string;
  stage_probability: number;
  deal_count: number;
  total_cents: number;
  unpriced_count: number;
};
export type TicketStageRow = {
  stage_key: string;
  stage_label: string;
  ticket_count: number;
  overdue_count: number;
};
export type BoardColumnRow = { column_key: string; column_label: string; item_count: number };
export type BoardRow = {
  board_id: string;
  board_name: string;
  item_count: number;
  by_column: BoardColumnRow[];
};
export type AgeRow = { key: string; label: string; count: number; avg_age_days: number | null };

export type DashboardSummary = {
  generated_at: string;
  pipeline: {
    stages: PipelineStageRow[];
    deal_count: number;
    pipeline_total_cents: number;
    won_count: number;
    won_total_cents: number;
    open_count: number;
    open_total_cents: number;
    lost_count: number;
    lost_total_cents: number;
    unpriced_count: number;
    // Sum of amount × stage probability — an expected-value style total,
    // labeled as probability-weighted wherever it is shown.
    weighted_total_cents: number;
  };
  workload: {
    tickets_by_stage: TicketStageRow[];
    ticket_count: number;
    overdue_count: number;
    open_tickets_without_sla: number;
    boards: BoardRow[];
    open_task_count: number;
    overdue_task_count: number;
  };
  timings: {
    // Every timing below is demo-timestamp arithmetic (now() minus a
    // stored timestamp), labeled as such in the UI. None of it diagnoses
    // anything; it only reports how long records have sat where they are.
    note: string;
    deal_age_days_by_stage: AgeRow[];
    ticket_age_days_by_stage: AgeRow[];
    ticket_sla_lead_days_avg: number | null;
    overdue_avg_days: number | null;
    enrollment_exit_avg_days: number | null;
    enrollment_exit_count: number;
    enrollment_completion_avg_days: number | null;
    enrollment_completion_count: number;
    board_age_days_by_board: { board_id: string; board_name: string; count: number; avg_age_days: number | null }[];
  };
};

const TIMINGS_NOTE =
  'Computed from demo timestamps at page load (now minus created / due / exit timestamps). ' +
  'These are durations only — not a diagnosis of why anything is slow.';

export async function getDashboardSummary(): Promise<DashboardSummary> {
  const generated = await qOne<{ t: Date }>('SELECT now() AS t');

  const stageRows = await q<Record<string, unknown>>(
    `SELECT s.key AS stage_key, s.label AS stage_label, s.probability AS stage_probability,
            count(d.id)::int AS deal_count,
            COALESCE(SUM(d.amount_cents), 0) AS total_cents,
            count(d.id) FILTER (WHERE d.amount_cents IS NULL)::int AS unpriced_count
     FROM deal_stages s LEFT JOIN deals d ON d.stage_key = s.key
     GROUP BY s.key, s.label, s.probability, s.sort_order ORDER BY s.sort_order ASC, s.key ASC`
  );
  const totals = await qOne<Record<string, unknown>>(
    `SELECT count(*)::int AS deal_count,
            COALESCE(SUM(d.amount_cents), 0) AS pipeline_total_cents,
            count(*) FILTER (WHERE d.stage_key = $1)::int AS won_count,
            COALESCE(SUM(d.amount_cents) FILTER (WHERE d.stage_key = $1), 0) AS won_total_cents,
            count(*) FILTER (WHERE d.stage_key NOT IN ($1, $2))::int AS open_count,
            COALESCE(SUM(d.amount_cents) FILTER (WHERE d.stage_key NOT IN ($1, $2)), 0) AS open_total_cents,
            count(*) FILTER (WHERE d.stage_key = $2)::int AS lost_count,
            COALESCE(SUM(d.amount_cents) FILTER (WHERE d.stage_key = $2), 0) AS lost_total_cents,
            count(*) FILTER (WHERE d.amount_cents IS NULL)::int AS unpriced_count,
            COALESCE(ROUND(SUM(d.amount_cents * sp.probability / 100.0)), 0) AS weighted_total_cents
     FROM deals d LEFT JOIN deal_stages sp ON sp.key = d.stage_key`,
    [WON_STAGE, LOST_STAGE]
  );

  const ticketStages = await q<Record<string, unknown>>(
    `SELECT s.key AS stage_key, s.label AS stage_label,
            count(t.id)::int AS ticket_count,
            count(t.id) FILTER (WHERE t.sla_due_at IS NOT NULL AND t.sla_due_at < now()
              AND t.stage_key NOT IN (${CLOSED_STAGES_SQL}))::int AS overdue_count
     FROM ticket_stages s LEFT JOIN tickets t ON t.stage_key = s.key
     GROUP BY s.key, s.label, s.sort_order ORDER BY s.sort_order ASC, s.key ASC`
  );
  const ticketTotals = await qOne<Record<string, unknown>>(
    `SELECT count(*)::int AS ticket_count,
            count(*) FILTER (WHERE sla_due_at IS NOT NULL AND sla_due_at < now()
              AND stage_key NOT IN (${CLOSED_STAGES_SQL}))::int AS overdue_count,
            count(*) FILTER (WHERE sla_due_at IS NULL
              AND stage_key NOT IN (${CLOSED_STAGES_SQL}))::int AS open_tickets_without_sla
     FROM tickets`
  );

  const boardRows = await q<{ id: string; name: string }>(
    'SELECT id, name FROM boards ORDER BY created_at ASC'
  );
  const boards: BoardRow[] = [];
  for (const b of boardRows) {
    const cols = await q<Record<string, unknown>>(
      `SELECT c.key AS column_key, c.label AS column_label, count(bi.id)::int AS item_count
       FROM board_columns c LEFT JOIN board_items bi
         ON bi.board_id = c.board_id AND bi.column_key = c.key
       WHERE c.board_id = $1
       GROUP BY c.key, c.label, c.sort_order ORDER BY c.sort_order ASC, c.key ASC`,
      [b.id]
    );
    const total = await qOne<{ c: number }>(
      'SELECT count(*)::int AS c FROM board_items WHERE board_id = $1',
      [b.id]
    );
    boards.push({
      board_id: b.id,
      board_name: b.name,
      item_count: total?.c ?? 0,
      by_column: cols.map((c) => ({
        column_key: String(c.column_key),
        column_label: String(c.column_label),
        item_count: n(c.item_count),
      })),
    });
  }

  const dealAge = await q<Record<string, unknown>>(
    `SELECT s.key AS key, s.label AS label, count(d.id)::int AS count,
            ROUND(AVG(EXTRACT(EPOCH FROM now() - d.created_at) / 86400)::numeric, 1)::float AS avg_age_days
     FROM deal_stages s JOIN deals d ON d.stage_key = s.key
     GROUP BY s.key, s.label, s.sort_order ORDER BY s.sort_order ASC, s.key ASC`
  );
  const ticketAge = await q<Record<string, unknown>>(
    `SELECT s.key AS key, s.label AS label, count(t.id)::int AS count,
            ROUND(AVG(EXTRACT(EPOCH FROM now() - t.created_at) / 86400)::numeric, 1)::float AS avg_age_days
     FROM ticket_stages s JOIN tickets t ON t.stage_key = s.key
     GROUP BY s.key, s.label, s.sort_order ORDER BY s.sort_order ASC, s.key ASC`
  );
  const slaLead = await qOne<{ avg: number | null }>(
    `SELECT ROUND(AVG(EXTRACT(EPOCH FROM sla_due_at - created_at) / 86400)::numeric, 1)::float AS avg
     FROM tickets WHERE sla_due_at IS NOT NULL`
  );
  const overdueAvg = await qOne<{ avg: number | null }>(
    `SELECT ROUND(AVG(EXTRACT(EPOCH FROM now() - sla_due_at) / 86400)::numeric, 1)::float AS avg
     FROM tickets
     WHERE sla_due_at IS NOT NULL AND sla_due_at < now()
       AND stage_key NOT IN (${CLOSED_STAGES_SQL})`
  );
  // Enrollment exit duration: first QUALIFYING exit event (same effective
  // exit-set rule as ENROLLMENT_SELECT) minus enrollment creation. An
  // exit event that does not qualify never starts this clock.
  const exitDur = await qOne<Record<string, unknown>>(
    `SELECT ROUND(AVG(EXTRACT(EPOCH FROM ex.first_exit - en.created_at) / 86400)::numeric, 1)::float AS avg_exit_days,
            count(*)::int AS exited_count
     FROM sequence_enrollments en
     JOIN LATERAL (
       SELECT MIN(e.created_at) AS first_exit FROM sequence_exit_events e
       WHERE e.enrollment_id = en.id AND ${exitQualifiesSql('e', 'en')}
     ) ex ON ex.first_exit IS NOT NULL`
  );
  // Enrollment completion duration: last done/skipped progress timestamp
  // minus enrollment creation, over enrollments whose computed status is
  // 'completed' (every step done/skipped, no qualifying exit event —
  // mirroring ENROLLMENT_SELECT). Zero-step sequences read completed but
  // have no progress timestamp, so they are excluded by the NOT NULL
  // condition rather than counted at zero days.
  const completionDur = await qOne<Record<string, unknown>>(
    `SELECT ROUND(AVG(EXTRACT(EPOCH FROM pr.last_done - en.created_at) / 86400)::numeric, 1)::float AS avg_completion_days,
            count(*)::int AS completed_count
     FROM sequence_enrollments en
     JOIN LATERAL (
       SELECT MAX(p.completed_at) AS last_done FROM sequence_step_progress p
       JOIN sequence_steps st ON st.id = p.step_id
       WHERE p.enrollment_id = en.id AND p.status IN ('done', 'skipped')
         AND st.sequence_id = en.sequence_id
     ) pr ON pr.last_done IS NOT NULL
     WHERE NOT EXISTS (SELECT 1 FROM sequence_steps st
                       WHERE st.sequence_id = en.sequence_id
                         AND NOT EXISTS (SELECT 1 FROM sequence_step_progress p
                                         WHERE p.enrollment_id = en.id
                                           AND p.step_id = st.id
                                           AND p.status IN ('done', 'skipped')))
       AND NOT EXISTS (SELECT 1 FROM sequence_exit_events e
                       WHERE e.enrollment_id = en.id AND ${exitQualifiesSql('e', 'en')})`
  );
  const boardAge = await q<Record<string, unknown>>(
    `SELECT b.id AS board_id, b.name AS board_name, count(bi.id)::int AS count,
            ROUND(AVG(EXTRACT(EPOCH FROM now() - bi.created_at) / 86400)::numeric, 1)::float AS avg_age_days
     FROM boards b LEFT JOIN board_items bi ON bi.board_id = b.id
     GROUP BY b.id, b.name ORDER BY b.created_at ASC`
  );

  const taskTotals = await qOne<Record<string, unknown>>(
    `SELECT count(*) FILTER (WHERE kind = 'task' AND status = 'open')::int AS open_task_count,
            count(*) FILTER (WHERE kind = 'task' AND status = 'open'
              AND due_at IS NOT NULL AND due_at < now())::int AS overdue_task_count
     FROM activities`
  );

  const t = totals ?? {};

  return {
    generated_at: (generated?.t instanceof Date ? generated.t : new Date()).toISOString(),
    pipeline: {
      stages: stageRows.map((r) => ({
        stage_key: String(r.stage_key),
        stage_label: String(r.stage_label),
        stage_probability: n(r.stage_probability),
        deal_count: n(r.deal_count),
        total_cents: n(r.total_cents),
        unpriced_count: n(r.unpriced_count),
      })),
      deal_count: n(t.deal_count),
      pipeline_total_cents: n(t.pipeline_total_cents),
      won_count: n(t.won_count),
      won_total_cents: n(t.won_total_cents),
      open_count: n(t.open_count),
      open_total_cents: n(t.open_total_cents),
      lost_count: n(t.lost_count),
      lost_total_cents: n(t.lost_total_cents),
      unpriced_count: n(t.unpriced_count),
      weighted_total_cents: n(t.weighted_total_cents),
    },
    workload: {
      tickets_by_stage: ticketStages.map((r) => ({
        stage_key: String(r.stage_key),
        stage_label: String(r.stage_label),
        ticket_count: n(r.ticket_count),
        overdue_count: n(r.overdue_count),
      })),
      ticket_count: n(ticketTotals?.ticket_count),
      overdue_count: n(ticketTotals?.overdue_count),
      open_tickets_without_sla: n(ticketTotals?.open_tickets_without_sla),
      boards,
      open_task_count: n(taskTotals?.open_task_count),
      overdue_task_count: n(taskTotals?.overdue_task_count),
    },
    timings: {
      note: TIMINGS_NOTE,
      deal_age_days_by_stage: dealAge.map((r) => ({
        key: String(r.key),
        label: String(r.label),
        count: n(r.count),
        avg_age_days: nOrNull(r.avg_age_days),
      })),
      ticket_age_days_by_stage: ticketAge.map((r) => ({
        key: String(r.key),
        label: String(r.label),
        count: n(r.count),
        avg_age_days: nOrNull(r.avg_age_days),
      })),
      ticket_sla_lead_days_avg: nOrNull(slaLead?.avg),
      overdue_avg_days: nOrNull(overdueAvg?.avg),
      enrollment_exit_avg_days: nOrNull(exitDur?.avg_exit_days),
      enrollment_exit_count: n(exitDur?.exited_count),
      enrollment_completion_avg_days: nOrNull(completionDur?.avg_completion_days),
      enrollment_completion_count: n(completionDur?.completed_count),
      board_age_days_by_board: boardAge.map((r) => ({
        board_id: String(r.board_id),
        board_name: String(r.board_name),
        count: n(r.count),
        avg_age_days: nOrNull(r.avg_age_days),
      })),
    },
  };
}
