import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { ENROLLMENT_SELECT, UUID_RE } from '@/lib/sequences';

// DELETE undoes a mistakenly recorded exit event (O5 fix round, QA #2).
// The event row is deleted and the enrollment is re-selected, so the
// computed status re-evaluates immediately: deleting the qualifying
// event that exited an enrollment returns it to active (or completed,
// if all steps are done/skipped) — the same computed-status tradeoff
// documented in lib/sequences.ts (QA #6). Deleting a non-qualifying
// event changes nothing about status. If another qualifying event
// remains, the enrollment stays exited. Malformed UUIDs and an event
// belonging to a different enrollment are both 404, matching the
// step-route scoping convention.
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; eventId: string }> }
) {
  const { id, eventId } = await params;
  if (!UUID_RE.test(id) || !UUID_RE.test(eventId)) {
    return NextResponse.json({ ok: false, error: 'exit event not found' }, { status: 404 });
  }
  const enrollment = await qOne(`${ENROLLMENT_SELECT} WHERE en.id = $1`, [id]);
  if (!enrollment) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const event = await qOne<{ id: string }>(
    'SELECT id FROM sequence_exit_events WHERE id = $1 AND enrollment_id = $2',
    [eventId, id]
  );
  if (!event) {
    return NextResponse.json({ ok: false, error: 'exit event not found' }, { status: 404 });
  }
  await q('DELETE FROM sequence_exit_events WHERE id = $1', [eventId]);
  const updated = await qOne(`${ENROLLMENT_SELECT} WHERE en.id = $1`, [id]);
  return NextResponse.json({ ok: true, deleted: eventId, enrollment: updated });
}
