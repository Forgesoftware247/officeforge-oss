import { NextRequest, NextResponse } from 'next/server';
import { q } from '@/lib/db';
import {
  ACTIVITY_SELECT,
  parseOptionalUuid,
  resolveActivityLinks,
  validateActivityCreate,
} from '@/lib/activities';
import { asRecord } from '@/lib/request-body.mjs';

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const filters: string[] = [];
  const values: unknown[] = [];
  let n = 1;
  const addUuid = (param: string, column: string) => {
    const raw = url.searchParams.get(param);
    if (raw === null || raw === '') return { ok: true as const };
    const parsed = parseOptionalUuid(raw, param);
    if (!parsed.ok) return parsed;
    if (parsed.value) {
      filters.push(`a.${column} = $${n}`);
      values.push(parsed.value);
      n += 1;
    }
    return { ok: true as const };
  };
  for (const [param, column] of [
    ['contact_id', 'contact_id'],
    ['company_id', 'company_id'],
    ['deal_id', 'deal_id'],
    ['ticket_id', 'ticket_id'],
    ['assignee_id', 'assignee_id'],
  ] as const) {
    const r = addUuid(param, column);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  }
  const kind = url.searchParams.get('kind');
  if (kind) {
    filters.push(`a.kind = $${n}`);
    values.push(kind);
    n += 1;
  }
  const status = url.searchParams.get('status');
  if (status) {
    filters.push(`a.status = $${n}`);
    values.push(status);
    n += 1;
  }
  const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
  const rows = await q(`${ACTIVITY_SELECT} ${where} ORDER BY a.created_at DESC, a.id DESC`, values);
  return NextResponse.json({ ok: true, activities: rows });
}

export async function POST(req: NextRequest) {
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const parsed = validateActivityCreate(body, new Date().toISOString());
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const linked = await resolveActivityLinks(parsed.value);
  if (!linked.ok) return NextResponse.json({ ok: false, error: linked.error }, { status: 400 });
  const v = linked.value;
  const rows = await q(
    `INSERT INTO activities (kind, title, body, status, due_at, completed_at, contact_id, company_id, deal_id, ticket_id, assignee_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [v.kind, v.title, v.body, v.status, v.due_at, v.completed_at, v.contact_id, v.company_id, v.deal_id, v.ticket_id, v.assignee_id],
  );
  const created = await q(`${ACTIVITY_SELECT} WHERE a.id = $1`, [rows[0].id]);
  return NextResponse.json({ ok: true, activity: created[0] });
}
