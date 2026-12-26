// Read-only queries for the follow-up queue (FF_FOLLOW_UPS). No writes.
import { q } from './db';
import { ACTIVITY_SELECT } from './activities';
import { bucketTasks, staleDeals, isFollowUpsEnabled, DEFAULT_TZ } from './follow-ups.mjs';

export function followUpsEnabled(): boolean {
  return isFollowUpsEnabled(process.env as Record<string, string | undefined>);
}

export type FollowUpTask = {
  id: string; kind: string; title: string | null; status: string | null; due_at: string | null;
  contact_id: string | null; company_id: string | null; deal_id: string | null; ticket_id: string | null;
  contact_name: string | null; company_name: string | null; deal_name: string | null;
  ticket_title: string | null; assignee_name: string | null;
};
export type ColdDeal = {
  id: string; name: string; stage_key: string; stage_label: string | null; amount_cents: string | null;
  company_name: string | null; created_at: string; last_activity_at: string | null; next_task_due_at: string | null;
};

export async function loadFollowUps(now: Date, staleDays: number, tz = process.env.OFFICE_TIME_ZONE || DEFAULT_TZ) {
  const tasks = await q<FollowUpTask>(`${ACTIVITY_SELECT} WHERE a.kind = 'task' AND a.status = 'open'`);
  const deals = await q<ColdDeal>(
    `SELECT d.id, d.name, d.stage_key, s.label AS stage_label, d.amount_cents, co.name AS company_name, d.created_at,
       (SELECT max(a.created_at) FROM activities a WHERE a.deal_id = d.id) AS last_activity_at,
       (SELECT min(a.due_at) FROM activities a
          WHERE a.deal_id = d.id AND a.kind = 'task' AND a.status = 'open' AND a.due_at >= $1) AS next_task_due_at
     FROM deals d
     LEFT JOIN deal_stages s ON s.key = d.stage_key
     LEFT JOIN companies co ON co.id = d.company_id
     WHERE d.stage_key NOT IN ('won', 'lost')`,
    [now.toISOString()]
  );
  return { tz, stale_days: staleDays, tasks: bucketTasks(tasks, now, tz), cold_deals: staleDeals(deals, now, staleDays) };
}
