import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import {
  ACTIVITY_SELECT,
  type ActivityFields,
  resolveActivityLinks,
  validateActivityPatch,
  UUID_RE,
} from '@/lib/activities';
import { activityColumnsToWrite } from '@/lib/patch-columns.mjs';
import { asRecord } from '@/lib/request-body.mjs';

type ActivityRow = Omit<ActivityFields, 'due_at' | 'completed_at'> & {
  id: string;
  due_at: string | Date | null;
  completed_at: string | Date | null;
};

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const row = await qOne(`${ACTIVITY_SELECT} WHERE a.id = $1`, [id]);
  if (!row) return NextResponse.json({ ok: false, error: 'activity not found' }, { status: 404 });
  return NextResponse.json({ ok: true, activity: row });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const existing = await qOne<ActivityRow>(
    `SELECT id, kind, title, body, status, due_at, completed_at,
            contact_id, company_id, deal_id, ticket_id, assignee_id
     FROM activities WHERE id = $1`,
    [id],
  );
  if (!existing) return NextResponse.json({ ok: false, error: 'activity not found' }, { status: 404 });
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const current: ActivityFields = {
    kind: existing.kind,
    title: existing.title,
    body: existing.body,
    status: existing.status,
    due_at: existing.due_at instanceof Date ? existing.due_at.toISOString() : existing.due_at,
    completed_at: existing.completed_at instanceof Date ? existing.completed_at.toISOString() : existing.completed_at,
    contact_id: existing.contact_id,
    company_id: existing.company_id,
    deal_id: existing.deal_id,
    ticket_id: existing.ticket_id,
    assignee_id: existing.assignee_id,
  };
  const parsed = validateActivityPatch(current, body, new Date().toISOString());
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const linked = await resolveActivityLinks(parsed.value);
  if (!linked.ok) return NextResponse.json({ ok: false, error: linked.error }, { status: 400 });
  const v = linked.value;
  const cols = activityColumnsToWrite(body);
  if (cols.length === 0) {
    const updated = await qOne(`${ACTIVITY_SELECT} WHERE a.id = $1`, [id]);
    return NextResponse.json({ ok: true, activity: updated });
  }
  const sets = cols.map((col, i) => `${col} = $${i + 1}`);
  const values = cols.map((col) => v[col as keyof ActivityFields]);
  await q(`UPDATE activities SET ${sets.join(', ')} WHERE id = $${cols.length + 1}`, [...values, id]);
  const updated = await qOne(`${ACTIVITY_SELECT} WHERE a.id = $1`, [id]);
  return NextResponse.json({ ok: true, activity: updated });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const existing = await qOne('SELECT id FROM activities WHERE id = $1', [id]);
  if (!existing) return NextResponse.json({ ok: false, error: 'activity not found' }, { status: 404 });
  await q('DELETE FROM activities WHERE id = $1', [id]);
  return NextResponse.json({ ok: true, deleted: id });
}
