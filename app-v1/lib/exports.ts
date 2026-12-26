// What each CSV export contains. Read-only SELECTs; nothing here writes.
// Columns use plain office words, money in dollars, timestamps in ISO-8601
// UTC (spreadsheets parse them and the office can format to local time).
import { q } from './db';
import { centsToDollars, toCsv } from './csv.mjs';

type Row = Record<string, unknown>;
type Column = [header: string, key: string, format?: (v: unknown) => unknown];

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ?? '');

const SPECS: Record<string, { sql: string; columns: Column[] }> = {
  contacts: {
    sql: `SELECT c.id, c.display_name, c.email, c.phone, co.name AS company_name,
                 ca.name AS campaign_name, c.attribution_source_key, c.created_at
          FROM contacts c
          LEFT JOIN companies co ON co.id = c.company_id
          LEFT JOIN campaigns ca ON ca.id = c.attribution_campaign_id
          ORDER BY c.created_at ASC`,
    columns: [['Name', 'display_name'], ['Email', 'email'], ['Phone', 'phone'], ['Company', 'company_name'],
      ['Campaign', 'campaign_name'], ['Source', 'attribution_source_key'], ['Created (UTC)', 'created_at', iso], ['Oak Office ID', 'id']],
  },
  companies: {
    sql: `SELECT co.id, co.name, co.phone, co.website, co.created_at,
                 (SELECT count(*)::int FROM contacts c WHERE c.company_id = co.id) AS contact_count,
                 (SELECT count(*)::int FROM deals d WHERE d.company_id = co.id) AS deal_count
          FROM companies co ORDER BY co.created_at ASC`,
    columns: [['Company', 'name'], ['Phone', 'phone'], ['Website', 'website'], ['Contacts', 'contact_count'],
      ['Deals', 'deal_count'], ['Created (UTC)', 'created_at', iso], ['Oak Office ID', 'id']],
  },
  deals: {
    sql: `SELECT d.id, d.name, s.label AS stage_label, s.probability, d.amount_cents, d.lost_reason,
                 co.name AS company_name, c.display_name AS contact_name, ca.name AS campaign_name, d.created_at
          FROM deals d
          LEFT JOIN deal_stages s ON s.key = d.stage_key
          LEFT JOIN companies co ON co.id = d.company_id
          LEFT JOIN contacts c ON c.id = d.contact_id
          LEFT JOIN campaigns ca ON ca.id = d.attribution_campaign_id
          ORDER BY s.sort_order ASC, d.created_at ASC`,
    columns: [['Deal', 'name'], ['Stage', 'stage_label'], ['Probability %', 'probability'], ['Amount ($)', 'amount_cents', centsToDollars],
      ['Lost reason', 'lost_reason'], ['Company', 'company_name'], ['Contact', 'contact_name'], ['Campaign', 'campaign_name'],
      ['Created (UTC)', 'created_at', iso], ['Oak Office ID', 'id']],
  },
  tickets: {
    sql: `SELECT t.id, t.title, t.description, ts.label AS stage_label, t.priority, t.sla_due_at,
                 co.name AS company_name, c.display_name AS contact_name, a.display_name AS assignee_name, t.created_at
          FROM tickets t
          LEFT JOIN ticket_stages ts ON ts.key = t.stage_key
          LEFT JOIN companies co ON co.id = t.company_id
          LEFT JOIN contacts c ON c.id = t.contact_id
          LEFT JOIN contacts a ON a.id = t.assignee_id
          ORDER BY t.created_at ASC`,
    columns: [['Ticket', 'title'], ['Stage', 'stage_label'], ['Priority', 'priority'], ['SLA due (UTC)', 'sla_due_at', iso],
      ['Company', 'company_name'], ['Contact', 'contact_name'], ['Assignee', 'assignee_name'], ['Description', 'description'],
      ['Created (UTC)', 'created_at', iso], ['Oak Office ID', 'id']],
  },
  activities: {
    sql: `SELECT a.id, a.kind, a.title, a.body, a.status, a.due_at, a.completed_at,
                 c.display_name AS contact_name, co.name AS company_name, d.name AS deal_name, t.title AS ticket_title,
                 asg.display_name AS assignee_name, a.created_at
          FROM activities a
          LEFT JOIN contacts c ON c.id = a.contact_id
          LEFT JOIN companies co ON co.id = a.company_id
          LEFT JOIN deals d ON d.id = a.deal_id
          LEFT JOIN tickets t ON t.id = a.ticket_id
          LEFT JOIN contacts asg ON asg.id = a.assignee_id
          ORDER BY a.created_at ASC`,
    columns: [['Kind', 'kind'], ['Title', 'title'], ['Details', 'body'], ['Task status', 'status'], ['Due (UTC)', 'due_at', iso],
      ['Completed (UTC)', 'completed_at', iso], ['Contact', 'contact_name'], ['Company', 'company_name'], ['Deal', 'deal_name'],
      ['Ticket', 'ticket_title'], ['Assignee', 'assignee_name'], ['Created (UTC)', 'created_at', iso], ['Oak Office ID', 'id']],
  },
};

export const EXPORT_ENTITIES = Object.keys(SPECS);

export function isExportEntity(entity: string): boolean {
  return Object.prototype.hasOwnProperty.call(SPECS, entity);
}

export async function buildExportCsv(entity: string): Promise<{ csv: string; rows: number }> {
  const spec = SPECS[entity];
  const data = await q<Row>(spec.sql);
  const rows = data.map((r) => spec.columns.map(([, key, fmt]) => (fmt ? fmt(r[key]) : r[key])));
  return { csv: toCsv(spec.columns.map(([h]) => h), rows), rows: rows.length };
}
