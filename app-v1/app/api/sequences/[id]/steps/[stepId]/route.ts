import { NextRequest, NextResponse } from 'next/server';
import { q, qOne, withTx } from '@/lib/db';
import {
  CHANNELS, EXIT_CONDITIONS, parseNonNegInt, UUID_RE,
} from '@/lib/sequences';

async function getStep(sequenceId: string, stepId: string) {
  if (!UUID_RE.test(sequenceId) || !UUID_RE.test(stepId)) return null;
  return qOne(
    `SELECT id, sequence_id, step_order, channel, delay_days, template, exit_condition, created_at
     FROM sequence_steps WHERE id = $1 AND sequence_id = $2`,
    [stepId, sequenceId]
  );
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; stepId: string }> }
) {
  const { id, stepId } = await params;
  const existing = await getStep(id, stepId);
  if (!existing) return NextResponse.json({ ok: false, error: 'step not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  // Validate EVERYTHING before the single UPDATE: no partial mutation.
  const sets: string[] = [];
  const values: unknown[] = [];
  let n = 1;
  const add = (clause: string, value: unknown) => {
    sets.push(`${clause} = $${n}`);
    values.push(value);
    n += 1;
  };
  if (body.channel !== undefined) {
    if (typeof body.channel !== 'string' || !(CHANNELS as readonly string[]).includes(body.channel)) {
      return NextResponse.json(
        { ok: false, error: `channel must be one of: ${CHANNELS.join(', ')}` },
        { status: 400 }
      );
    }
    add('channel', body.channel);
  }
  // Null rule (QA #5, documented in lib/sequences.ts): delay_days and
  // step_order are NOT NULL columns, so an explicit null (or empty
  // string) is a 400, not a silent no-op — the old code swallowed it
  // and could answer "nothing to update" for a client that sent a field.
  // Template/exit_condition nulls still clear (nullable columns).
  if (body.delay_days !== undefined) {
    if (body.delay_days === null || body.delay_days === '') {
      return NextResponse.json({ ok: false, error: 'delay_days cannot be null' }, { status: 400 });
    }
    const delay = parseNonNegInt(body.delay_days, 'delay_days');
    if (!delay.ok) return NextResponse.json({ ok: false, error: delay.error }, { status: 400 });
    if (delay.value !== null) add('delay_days', delay.value);
  }
  // Reorder semantics (QA #4): the PATCHed step_order is the desired
  // 0-based POSITION in the sequence's step list (the UI shows "Step
  // N" as position + 1, so typing 1 means second place). The move
  // inserts at that position and renumbers the whole sequence densely
  // 0..n-1 in one transaction — never "sort after the incumbent" on a
  // collision, and no two steps can share an order after a PATCH.
  // (POST with an explicit order still places by raw value; the next
  // PATCH reorder, or the index-based UI labels, keeps display sane.)
  let reorderTo: number | null = null;
  if (body.step_order !== undefined) {
    if (body.step_order === null || body.step_order === '') {
      return NextResponse.json({ ok: false, error: 'step_order cannot be null' }, { status: 400 });
    }
    const order = parseNonNegInt(body.step_order, 'step_order');
    if (!order.ok) return NextResponse.json({ ok: false, error: order.error }, { status: 400 });
    reorderTo = order.value;
  }
  if (body.template !== undefined) {
    add(
      'template',
      typeof body.template === 'string' && body.template.trim() ? body.template.trim() : null
    );
  }
  if (body.exit_condition !== undefined) {
    const ec =
      body.exit_condition === null || body.exit_condition === '' ? null : body.exit_condition;
    if (
      ec !== null &&
      (typeof ec !== 'string' || !(EXIT_CONDITIONS as readonly string[]).includes(ec))
    ) {
      return NextResponse.json(
        { ok: false, error: `exit_condition must be one of: ${EXIT_CONDITIONS.join(', ')} or null` },
        { status: 400 }
      );
    }
    add('exit_condition', ec);
  }
  if (sets.length === 0 && reorderTo === null) {
    return NextResponse.json({ ok: false, error: 'nothing to update' }, { status: 400 });
  }
  if (reorderTo !== null) {
    const target = reorderTo;
    await withTx(async (txq) => {
      const rows = await txq<{ id: string }>(
        `SELECT id FROM sequence_steps WHERE sequence_id = $1
         ORDER BY step_order ASC, created_at ASC`,
        [id]
      );
      const ids = rows.map((r) => r.id).filter((x) => x !== stepId);
      const pos = Math.max(0, Math.min(target, ids.length));
      ids.splice(pos, 0, stepId);
      for (let i = 0; i < ids.length; i += 1) {
        await txq('UPDATE sequence_steps SET step_order = $1 WHERE id = $2', [i, ids[i]]);
      }
    });
  }
  if (sets.length > 0) {
    await q(`UPDATE sequence_steps SET ${sets.join(', ')} WHERE id = $${n}`, [...values, stepId]);
  }
  const updated = await getStep(id, stepId);
  return NextResponse.json({ ok: true, step: updated });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; stepId: string }> }
) {
  const { id, stepId } = await params;
  const existing = await getStep(id, stepId);
  if (!existing) return NextResponse.json({ ok: false, error: 'step not found' }, { status: 404 });
  // A step with enrollment progress or dry-run executions is history:
  // deleting it would silently rewrite what enrollments did, so it is a
  // 409 instead of a cascade. Steps with no references delete cleanly.
  const refs = await qOne<{ n: string }>(
    `SELECT (SELECT count(*) FROM sequence_step_progress WHERE step_id = $1)
           + (SELECT count(*) FROM sequence_step_executions WHERE step_id = $1) AS n`,
    [stepId]
  );
  if (refs && Number(refs.n) > 0) {
    return NextResponse.json(
      { ok: false, error: 'step has enrollment progress or executions and cannot be deleted' },
      { status: 409 }
    );
  }
  await q('DELETE FROM sequence_steps WHERE id = $1', [stepId]);
  return NextResponse.json({ ok: true, deleted: stepId });
}
