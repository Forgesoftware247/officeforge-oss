import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { ENROLLMENT_SELECT, EXIT_EVENT_KINDS, UUID_RE } from '@/lib/sequences';

// Records a reply/booking event for an enrollment. This is the ONLY way an
// enrollment exits: the event is stored, and the computed status flips
// (or not) by the deterministic exit rule in lib/sequences.ts — a
// non-qualifying kind (e.g. a booking when the steps only exit on reply)
// is still recorded, but the enrollment stays active. No message is sent
// by this endpoint; it only records that a reply/booking happened.
// A mistaken event can be undone via DELETE .../exit-events/[eventId],
// which re-evaluates the computed status (see lib/sequences.ts QA #6).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const enrollment = await qOne<{ status: string }>(
    `${ENROLLMENT_SELECT} WHERE en.id = $1`,
    [id]
  );
  if (!enrollment) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const body = await req.json().catch(() => ({}));
  if (typeof body.kind !== 'string' || !(EXIT_EVENT_KINDS as readonly string[]).includes(body.kind)) {
    return NextResponse.json(
      { ok: false, error: `kind must be one of: ${EXIT_EVENT_KINDS.join(', ')}` },
      { status: 400 }
    );
  }
  const note =
    typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  if (enrollment.status === 'exited') {
    return NextResponse.json(
      { ok: false, error: 'enrollment already exited' },
      { status: 409 }
    );
  }
  const rows = await q<{ id: string }>(
    `INSERT INTO sequence_exit_events (enrollment_id, kind, note)
     VALUES ($1, $2, $3) RETURNING id`,
    [id, body.kind, note]
  );
  const updated = await qOne(`${ENROLLMENT_SELECT} WHERE en.id = $1`, [id]);
  return NextResponse.json({ ok: true, exitEventId: rows[0].id, enrollment: updated });
}
