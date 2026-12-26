import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { ENROLLMENT_SELECT, UUID_RE } from '@/lib/sequences';

// Dry-run step preview. Logs an execution row and returns the step's
// template as the preview — and NOTHING is sent. No email/text/call
// provider is ever called from this endpoint (v0 has none wired at all);
// the row exists so a demo can show what WOULD go out. The step's
// progress is untouched: previewing does not advance the sequence.
// Only an active enrollment can be previewed (exited is terminal,
// completed has no next step).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  const enrollment = await qOne<{ status: string; sequence_id: string }>(
    `${ENROLLMENT_SELECT} WHERE en.id = $1`,
    [id]
  );
  if (!enrollment) {
    return NextResponse.json({ ok: false, error: 'enrollment not found' }, { status: 404 });
  }
  if (enrollment.status === 'exited') {
    return NextResponse.json(
      { ok: false, error: 'enrollment exited; nothing to preview' },
      { status: 409 }
    );
  }
  if (enrollment.status === 'completed') {
    return NextResponse.json(
      { ok: false, error: 'sequence complete; no next step to preview' },
      { status: 409 }
    );
  }
  const body = await req.json().catch(() => ({}));
  let step;
  if (body.step_id !== undefined && body.step_id !== null && body.step_id !== '') {
    if (typeof body.step_id !== 'string' || !UUID_RE.test(body.step_id)) {
      return NextResponse.json({ ok: false, error: 'step_id malformed' }, { status: 400 });
    }
    step = await qOne(
      `SELECT id, step_order, channel, delay_days, template, exit_condition
       FROM sequence_steps WHERE id = $1 AND sequence_id = $2`,
      [body.step_id, enrollment.sequence_id]
    );
    if (!step) {
      return NextResponse.json(
        { ok: false, error: 'step does not belong to this enrollment\'s sequence' },
        { status: 400 }
      );
    }
  } else {
    // Default: the next pending step (lowest order without a
    // done/skipped progress row).
    step = await qOne(
      `SELECT st.id, st.step_order, st.channel, st.delay_days, st.template, st.exit_condition
       FROM sequence_steps st
       WHERE st.sequence_id = $1
         AND NOT EXISTS (SELECT 1 FROM sequence_step_progress p
                         WHERE p.enrollment_id = $2 AND p.step_id = st.id
                           AND p.status IN ('done', 'skipped'))
       ORDER BY st.step_order ASC, st.created_at ASC LIMIT 1`,
      [enrollment.sequence_id, id]
    );
    if (!step) {
      return NextResponse.json(
        { ok: false, error: 'no pending step to preview' },
        { status: 409 }
      );
    }
  }
  const rows = await q<{ id: string }>(
    `INSERT INTO sequence_step_executions (enrollment_id, step_id, channel, preview_text)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [id, (step as { id: string }).id, (step as { channel: string }).channel, (step as { template: string | null }).template]
  );
  return NextResponse.json({
    ok: true,
    dry_run: true,
    message: 'Dry run only — no real message was sent.',
    execution_id: rows[0].id,
    step,
  });
}
