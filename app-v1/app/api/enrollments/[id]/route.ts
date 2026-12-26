import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { ENROLLMENT_SELECT, STEP_STATUSES, UUID_RE } from '@/lib/sequences';

async function getEnrollment(id: string) {
  if (!UUID_RE.test(id)) return null;
  return qOne(`${ENROLLMENT_SELECT} WHERE en.id = $1`, [id]);
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const enrollment = await getEnrollment(id);
  if (!enrollment) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const steps = await q(
    `SELECT st.id, st.step_order, st.channel, st.delay_days, st.template, st.exit_condition,
            COALESCE(p.status, 'pending') AS progress_status, p.completed_at
     FROM sequence_steps st
     LEFT JOIN sequence_step_progress p
       ON p.step_id = st.id AND p.enrollment_id = $1
     WHERE st.sequence_id = $2 ORDER BY st.step_order ASC, st.created_at ASC`,
    [id, (enrollment as { sequence_id: string }).sequence_id]
  );
  const exitEvents = await q(
    `SELECT id, kind, note, created_at FROM sequence_exit_events
     WHERE enrollment_id = $1 ORDER BY created_at ASC`,
    [id]
  );
  const executions = await q(
    `SELECT id, step_id, channel, preview_text, created_at FROM sequence_step_executions
     WHERE enrollment_id = $1 ORDER BY created_at ASC`,
    [id]
  );
  return NextResponse.json({ ok: true, enrollment, steps, exitEvents, executions });
}

// PATCH marks step progress: { step_id, step_status: 'done' | 'skipped' |
// 'pending' }. The step must belong to the enrollment's sequence (400
// otherwise, never a cross-sequence write). An exited enrollment is
// terminal: its steps no longer advance (409). Progress upserts, so a
// step added after enrollment still gains a row the first time it is
// marked — the computed status treats a missing row as "not done" until
// then. Completed is NOT terminal (QA #6): marking a completed
// enrollment's step back to 'pending' reopens it to active, and
// re-enables dry-run — only exited blocks progress changes.
//
// DELETE (O5 fix round, QA #2): removes the enrollment and, via the
// ON DELETE CASCADE FKs, its pending progress rows and dry-run
// execution logs. It is BLOCKED (409) while real history exists —
// done/skipped progress rows or recorded exit events — because
// deleting those would silently rewrite what happened; the 409 names
// the remedy (mark steps back to pending, delete the exit events via
// DELETE .../exit-events/[eventId], then delete). Pending progress
// rows are not history (they are auto-created at enrollment), and
// dry-run executions are preview logs, never sent messages, so neither
// blocks deletion. This keeps sequence deletion reachable: a sequence
// with enrollments is 409 until its enrollments are deleted this way.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const enrollment = await getEnrollment(id);
  if (!enrollment) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const history = await qOne<{ n: string }>(
    `SELECT ((SELECT count(*) FROM sequence_step_progress
              WHERE enrollment_id = $1 AND status IN ('done', 'skipped'))
            + (SELECT count(*) FROM sequence_exit_events
              WHERE enrollment_id = $1))::text AS n`,
    [id]
  );
  if (history && Number(history.n) > 0) {
    return NextResponse.json(
      { ok: false, error: 'enrollment has done/skipped step progress or recorded exit events and cannot be deleted; mark steps back to pending and delete the exit events first' },
      { status: 409 }
    );
  }
  await q('DELETE FROM sequence_enrollments WHERE id = $1', [id]);
  return NextResponse.json({ ok: true, deleted: id });
}
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const enrollment = await getEnrollment(id);
  if (!enrollment) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const body = await req.json().catch(() => ({}));
  const step_id = body.step_id;
  if (typeof step_id !== 'string' || !UUID_RE.test(step_id)) {
    return NextResponse.json({ ok: false, error: 'step_id malformed' }, { status: 400 });
  }
  if (
    typeof body.step_status !== 'string' ||
    !(STEP_STATUSES as readonly string[]).includes(body.step_status)
  ) {
    return NextResponse.json(
      { ok: false, error: `step_status must be one of: ${STEP_STATUSES.join(', ')}` },
      { status: 400 }
    );
  }
  const step = await qOne<{ id: string }>(
    'SELECT id FROM sequence_steps WHERE id = $1 AND sequence_id = $2',
    [step_id, (enrollment as { sequence_id: string }).sequence_id]
  );
  if (!step) {
    return NextResponse.json(
      { ok: false, error: 'step does not belong to this enrollment\'s sequence' },
      { status: 400 }
    );
  }
  if ((enrollment as { status: string }).status === 'exited') {
    return NextResponse.json(
      { ok: false, error: 'enrollment exited; steps no longer advance' },
      { status: 409 }
    );
  }
  const completed_at = body.step_status === 'pending' ? null : new Date().toISOString();
  await q(
    `INSERT INTO sequence_step_progress (enrollment_id, step_id, status, completed_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (enrollment_id, step_id)
     DO UPDATE SET status = EXCLUDED.status, completed_at = EXCLUDED.completed_at`,
    [id, step_id, body.step_status, completed_at]
  );
  const updated = await getEnrollment(id);
  return NextResponse.json({ ok: true, enrollment: updated });
}
