import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { resolveRef } from '@/lib/deals';
import { parseSlaDue, PRIORITIES, stageExists, TICKET_SELECT, UUID_RE } from '@/lib/tickets';
import { asRecord } from '@/lib/request-body.mjs';
import { rejectNul } from '@/lib/text-field.mjs';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A malformed UUID in a uuid-typed comparison throws 22P02 inside
  // Postgres (a 500); treat it as "not found" (O3 board-route pattern).
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'ticket not found' }, { status: 404 });
  }
  const existing = await qOne<{ id: string }>('SELECT id FROM tickets WHERE id = $1', [id]);
  if (!existing) return NextResponse.json({ ok: false, error: 'ticket not found' }, { status: 404 });
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const badText = rejectNul(body.title, 'title') || rejectNul(body.description, 'description');
  if (badText) return NextResponse.json({ ok: false, error: badText.error }, { status: 400 });

  // Validate EVERYTHING before the single UPDATE: no partial mutation on
  // a 400, same rule as the deals PATCH.
  const sets: string[] = [];
  const values: unknown[] = [];
  let n = 1;
  const add = (clause: string, value: unknown) => {
    sets.push(`${clause} = $${n}`);
    values.push(value);
    n += 1;
  };
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return NextResponse.json({ ok: false, error: 'title required' }, { status: 400 });
    }
    add('title', body.title.trim());
  }
  if (body.description !== undefined) {
    add(
      'description',
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim()
        : null
    );
  }
  if (body.stage_key !== undefined) {
    if (typeof body.stage_key !== 'string' || !body.stage_key) {
      return NextResponse.json({ ok: false, error: 'stage_key invalid' }, { status: 400 });
    }
    if (!(await stageExists(body.stage_key))) {
      return NextResponse.json({ ok: false, error: `unknown stage_key: ${body.stage_key}` }, { status: 400 });
    }
    add('stage_key', body.stage_key);
  }
  if (body.priority !== undefined) {
    if (typeof body.priority !== 'string' || !(PRIORITIES as readonly string[]).includes(body.priority)) {
      return NextResponse.json(
        { ok: false, error: `priority must be one of: ${PRIORITIES.join(', ')}` },
        { status: 400 }
      );
    }
    add('priority', body.priority);
  }
  if (body.sla_due_at !== undefined) {
    const sla = parseSlaDue(body.sla_due_at);
    if (!sla.ok) return NextResponse.json({ ok: false, error: sla.error }, { status: 400 });
    add('sla_due_at', sla.value);
  }
  if (body.company_id !== undefined) {
    const company = await resolveRef('companies', body.company_id);
    if (!company.ok) return NextResponse.json({ ok: false, error: company.error }, { status: 400 });
    add('company_id', company.value);
  }
  if (body.contact_id !== undefined) {
    const contact = await resolveRef('contacts', body.contact_id);
    if (!contact.ok) return NextResponse.json({ ok: false, error: contact.error }, { status: 400 });
    add('contact_id', contact.value);
  }
  if (body.assignee_id !== undefined) {
    const assignee = await resolveRef('contacts', body.assignee_id, 'assignee_id');
    if (!assignee.ok) return NextResponse.json({ ok: false, error: assignee.error }, { status: 400 });
    add('assignee_id', assignee.value);
  }
  if (sets.length === 0) {
    return NextResponse.json({ ok: false, error: 'nothing to update' }, { status: 400 });
  }
  await q(`UPDATE tickets SET ${sets.join(', ')} WHERE id = $${n}`, [...values, id]);
  const updated = await qOne(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
  return NextResponse.json({ ok: true, ticket: updated });
}
