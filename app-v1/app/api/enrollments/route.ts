import { NextRequest, NextResponse } from 'next/server';
import { q, qOne, withTx } from '@/lib/db';
import { resolveRef } from '@/lib/deals';
import { ENROLLMENT_SELECT, resolveSeqRef } from '@/lib/sequences';

export async function GET() {
  const rows = await q(`${ENROLLMENT_SELECT} ORDER BY en.created_at ASC`);
  return NextResponse.json({ ok: true, enrollments: rows });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  // Validate EVERYTHING before any write: no partial mutation on a 400.
  const sequence = await resolveSeqRef('sequences', body.sequence_id);
  if (!sequence.ok) return NextResponse.json({ ok: false, error: sequence.error }, { status: 400 });
  if (sequence.value === null) {
    return NextResponse.json({ ok: false, error: 'sequence_id required' }, { status: 400 });
  }
  const contact = await resolveRef('contacts', body.contact_id);
  if (!contact.ok) return NextResponse.json({ ok: false, error: contact.error }, { status: 400 });
  if (contact.value === null) {
    return NextResponse.json({ ok: false, error: 'contact_id required' }, { status: 400 });
  }
  const deal = await resolveSeqRef('deals', body.deal_id);
  if (!deal.ok) return NextResponse.json({ ok: false, error: deal.error }, { status: 400 });
  // Duplicate guard: one ACTIVE enrollment per (contact, sequence).
  // A contact may re-enter after finishing or exiting (a new row), but
  // two live rows for the same pair would double every follow-up.
  // status is a computed CASE alias: Postgres cannot filter on it in the
  // same WHERE, so wrap the shared SELECT as a subquery first.
  const activeDup = await qOne<{ id: string }>(
    `SELECT id FROM (${ENROLLMENT_SELECT}) sub
     WHERE sequence_id = $1 AND contact_id = $2 AND status = 'active' LIMIT 1`,
    [sequence.value, contact.value]
  );
  if (activeDup) {
    return NextResponse.json(
      { ok: false, error: 'contact already actively enrolled in this sequence', enrollment_id: activeDup.id },
      { status: 409 }
    );
  }
  // Enrollment + its pending progress rows commit together: a row with
  // no progress rows would read "completed" for a sequence with steps
  // (vacuous truth in the computed status), which is never intended.
  const enrollmentId = await withTx(async (txq) => {
    const rows = await txq<{ id: string }>(
      `INSERT INTO sequence_enrollments (sequence_id, contact_id, deal_id)
       VALUES ($1, $2, $3) RETURNING id`,
      [sequence.value, contact.value, deal.value]
    );
    const eid = rows[0].id;
    await txq(
      `INSERT INTO sequence_step_progress (enrollment_id, step_id, status)
       SELECT $1, st.id, 'pending' FROM sequence_steps st WHERE st.sequence_id = $2`,
      [eid, sequence.value]
    );
    return eid;
  });
  const enrollment = await qOne(`${ENROLLMENT_SELECT} WHERE en.id = $1`, [enrollmentId]);
  return NextResponse.json({ ok: true, enrollment });
}
