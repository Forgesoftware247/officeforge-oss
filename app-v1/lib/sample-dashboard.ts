import type { DashboardSummary } from './dashboard';

/** Sample HVAC / generator office numbers used when the database is not configured. */
export function sampleDashboard(): DashboardSummary {
  return {
    generated_at: new Date().toISOString(),
    pipeline: {
      stages: [
        { stage_key: 'new', stage_label: 'New', stage_probability: 10, deal_count: 6, total_cents: 1_240_000, unpriced_count: 1 },
        { stage_key: 'qualified', stage_label: 'Qualified', stage_probability: 40, deal_count: 4, total_cents: 2_180_000, unpriced_count: 0 },
        { stage_key: 'quoted', stage_label: 'Quoted', stage_probability: 60, deal_count: 5, total_cents: 4_860_000, unpriced_count: 0 },
        { stage_key: 'won', stage_label: 'Won', stage_probability: 100, deal_count: 3, total_cents: 2_920_000, unpriced_count: 0 },
        { stage_key: 'lost', stage_label: 'Lost', stage_probability: 0, deal_count: 2, total_cents: 780_000, unpriced_count: 0 },
      ],
      deal_count: 20,
      pipeline_total_cents: 8_280_000,
      won_count: 3,
      won_total_cents: 2_920_000,
      open_count: 15,
      open_total_cents: 8_280_000,
      lost_count: 2,
      lost_total_cents: 780_000,
      unpriced_count: 1,
      weighted_total_cents: 4_412_000,
    },
    workload: {
      tickets_by_stage: [
        { stage_key: 'open', stage_label: 'Open', ticket_count: 7, overdue_count: 2 },
        { stage_key: 'waiting', stage_label: 'Waiting', ticket_count: 3, overdue_count: 0 },
        { stage_key: 'done', stage_label: 'Done', ticket_count: 11, overdue_count: 0 },
      ],
      ticket_count: 21,
      overdue_count: 2,
      open_tickets_without_sla: 3,
      boards: [
        {
          board_id: 'sample-board',
          board_name: 'Install pipeline',
          item_count: 9,
          by_column: [
            { column_key: 'ready', column_label: 'Ready', item_count: 3 },
            { column_key: 'scheduled', column_label: 'Scheduled', item_count: 4 },
            { column_key: 'done', column_label: 'Done', item_count: 2 },
          ],
        },
      ],
      open_task_count: 4,
      overdue_task_count: 1,
    },
    timings: {
      note: 'Sample timings for layout only. Not computed from a live database.',
      deal_age_days_by_stage: [
        { key: 'new', label: 'New', count: 6, avg_age_days: 3 },
        { key: 'quoted', label: 'Quoted', count: 5, avg_age_days: 9 },
      ],
      ticket_age_days_by_stage: [
        { key: 'open', label: 'Open', count: 7, avg_age_days: 4 },
      ],
      ticket_sla_lead_days_avg: 2,
      overdue_avg_days: 1.5,
      enrollment_exit_avg_days: 5,
      enrollment_exit_count: 4,
      enrollment_completion_avg_days: 8,
      enrollment_completion_count: 3,
      board_age_days_by_board: [{ board_id: 'sample-board', board_name: 'Install pipeline', count: 9, avg_age_days: 6 }],
    },
  };
}

export type SampleDeal = {
  id: string;
  name: string;
  stage_key: string;
  amount_cents: number | null;
  company_name: string | null;
};

export const SAMPLE_STAGES = [
  { key: 'new', label: 'New', probability: 10 },
  { key: 'qualified', label: 'Qualified', probability: 40 },
  { key: 'quoted', label: 'Quoted', probability: 60 },
  { key: 'won', label: 'Won', probability: 100 },
];

export const SAMPLE_DEALS: SampleDeal[] = [
  { id: 'd1', name: 'Coastal Family Clinic — 80 kW generator', stage_key: 'quoted', amount_cents: 6_240_000, company_name: 'Coastal Family Clinic' },
  { id: 'd2', name: 'Broussard — Carrier changeout', stage_key: 'qualified', amount_cents: 1_485_000, company_name: 'Broussard Residence' },
  { id: 'd3', name: 'Harbor View HOA — 4 RTU PM agreement', stage_key: 'new', amount_cents: 1_920_000, company_name: 'Harbor View HOA' },
  { id: 'd4', name: 'Patterson — 22 kW home standby', stage_key: 'won', amount_cents: 1_860_000, company_name: 'Patterson Family' },
  { id: 'd5', name: 'Fontenot — mini-split guest house', stage_key: 'quoted', amount_cents: 720_000, company_name: null },
  { id: 'd6', name: 'Pass Road Storage — annual load-bank', stage_key: 'new', amount_cents: 480_000, company_name: 'Pass Road Storage' },
];
