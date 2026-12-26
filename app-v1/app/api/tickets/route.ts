import { NextRequest, NextResponse } from 'next/server';
import { q, withTx } from '@/lib/db';
import { resolveRef } from '@/lib/deals';
import { parseSlaDue, PRIORITIES, stageExists, TICKET_SELECT } from '@/lib/tickets';
import { asRecord } from '@/lib/request-body.mjs';
import { rejectNul } from '@/lib/text-field.mjs';

export async function GET() {
  const rows = await q(`${TICKET_SELECT} ORDER BY t.created_at ASC`);
  return NextResponse.json({ ok: true, tickets: rows });
}

export async function POST(req: NextRequest) {
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const badText = rejectNul(body.title, 'title') || rejectNul(body.description, 'description');
  if (badText) return NextResponse.json({ ok: false, error: badText.error }, { status: 400 });
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) return NextResponse.json({ ok: false, error: 'title required' }, { status: 400 });
  // Validate EVERYTHING before the insert: no partial mutation on a 400.
  const stage_key = typeof body.stage_key === 'string' && body.stage_key ? body.stage_key : 'new';
  if (!(await stageExists(stage_key))) {
    return NextResponse.json({ ok: false, error: `unknown stage_key: ${stage_key}` }, { status: 400 });
  }
  const priority =
    typeof body.priority === 'string' && body.priority ? body.priority : 'medium';
  if (!(PRIORITIES as readonly string[]).includes(priority)) {
    return NextResponse.json(
      { ok: false, error: `priority must be one of: ${PRIORITIES.join(', ')}` },
      { status: 400 }
    );
  }
  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim()
      : null;
  const company = await resolveRef('companies', body.company_id);
  if (!company.ok) return NextResponse.json({ ok: false, error: company.error }, { status: 400 });
  const contact = await resolveRef('contacts', body.contact_id);
  if (!contact.ok) return NextResponse.json({ ok: false, error: contact.error }, { status: 400 });
  // Assignment is an FK to contacts (CRM ownership), not a free-text name,
  // so an assignee always resolves to a real contact or 400s — same
  // resolveRef path as company/contact, never a 500 from the FK.
  const assignee = await resolveRef('contacts', body.assignee_id, 'assignee_id');
  if (!assignee.ok) return NextResponse.json({ ok: false, error: assignee.error }, { status: 400 });
  const sla = parseSlaDue(body.sla_due_at);
  if (!sla.ok) return NextResponse.json({ ok: false, error: sla.error }, { status: 400 });
  // Ticket INSERT + reselect + webhook_outbox INSERT run inside one
  // withTx transaction (QA S-2, 2026-11-04): a failed outbox write
  // rolls the ticket back instead of 500ing after the ticket committed
  // (a client retry of that 500 used to create a duplicate ticket).
  const ticket = await withTx(async (txq) => {
    const rows = await txq<{ id: string }>(
      `INSERT INTO tickets (title, description, company_id, contact_id, assignee_id, stage_key, priority, sla_due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [title, description, company.value, contact.value, assignee.value, stage_key, priority, sla.value]
    );
    // Re-select via TICKET_SELECT (same shape as PATCH) so POST returns
    // stage_label / company_name / contact_name / assignee_name /
    // is_overdue instead of a raw INSERT row.
    const ticketRows = await txq(`${TICKET_SELECT} WHERE t.id = $1`, [rows[0].id]);
    // ticket.created webhook (sync hardening, 2026-11-04): the API contract
    // promises this event, but no delivery mechanism existed before this
    // pass. Honest first step — record the event in webhook_outbox with
    // status 'recorded'. NO real external send happens: the Field Oak peer
    // demo is not connected, so nothing is delivered anywhere; the row is
    // the audit trail and the queue a future delivery mechanism would drain.
    // contact.created/updated and deal.stage_changed are recorded the same way
    // from the contacts, intake, and deals routes.
    await txq(
      `INSERT INTO webhook_outbox (event, entity_kind, entity_id, payload)
       VALUES ('ticket.created', 'ticket', $1, $2::jsonb)`,
      [
        rows[0].id,
        JSON.stringify({
          id: rows[0].id,
          title,
          stage_key,
          priority,
          company_id: company.value,
          contact_id: contact.value,
          assignee_id: assignee.value,
          sla_due_at: sla.value,
        }),
      ]
    );
    return ticketRows[0] ?? null;
  });
  return NextResponse.json({ ok: true, ticket });
}
