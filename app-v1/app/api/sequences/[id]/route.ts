import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { UUID_RE } from '@/lib/sequences';

async function getSequence(id: string) {
  if (!UUID_RE.test(id)) return null;
  return qOne(
    `SELECT s.id, s.name, s.description, s.created_at,
            (SELECT count(*)::int FROM sequence_steps st WHERE st.sequence_id = s.id) AS step_count,
            (SELECT count(*)::int FROM sequence_enrollments en WHERE en.sequence_id = s.id) AS enrollment_count
     FROM sequences s WHERE s.id = $1`,
    [id]
  );
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sequence = await getSequence(id);
  if (!sequence) return NextResponse.json({ ok: false, error: 'sequence not found' }, { status: 404 });
  const steps = await q(
    `SELECT id, sequence_id, step_order, channel, delay_days, template, exit_condition, created_at
     FROM sequence_steps WHERE sequence_id = $1 ORDER BY step_order ASC, created_at ASC`,
    [id]
  );
  return NextResponse.json({ ok: true, sequence, steps });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const existing = await getSequence(id);
  if (!existing) return NextResponse.json({ ok: false, error: 'sequence not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  // Validate EVERYTHING before the single UPDATE: no partial mutation on
  // a 400, same rule as the deals/tickets PATCH routes.
  const sets: string[] = [];
  const values: unknown[] = [];
  let n = 1;
  const add = (clause: string, value: unknown) => {
    sets.push(`${clause} = $${n}`);
    values.push(value);
    n += 1;
  };
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) {
      return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
    }
    const dup = await qOne<{ id: string }>(
      'SELECT id FROM sequences WHERE lower(name) = lower($1) AND id <> $2 LIMIT 1',
      [body.name.trim(), id]
    );
    if (dup) {
      return NextResponse.json(
        { ok: false, error: 'sequence with this name already exists', sequence_id: dup.id },
        { status: 409 }
      );
    }
    add('name', body.name.trim());
  }
  if (body.description !== undefined) {
    add(
      'description',
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim()
        : null
    );
  }
  if (sets.length === 0) {
    return NextResponse.json({ ok: false, error: 'nothing to update' }, { status: 400 });
  }
  await q(`UPDATE sequences SET ${sets.join(', ')} WHERE id = $${n}`, [...values, id]);
  const updated = await getSequence(id);
  return NextResponse.json({ ok: true, sequence: updated });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const existing = await getSequence(id);
  if (!existing) return NextResponse.json({ ok: false, error: 'sequence not found' }, { status: 404 });
  // Steps cascade via ON DELETE CASCADE, but enrollments are history
  // (exit events, progress, dry-run logs hang off them): deleting a
  // sequence with enrollments would silently wipe that history, so it
  // is a 409 instead. Delete enrollments first via
  // DELETE /api/enrollments/[id] (itself 409 while an enrollment has
  // done/skipped progress or recorded exit events) or keep the sequence.
  const enr = await qOne<{ n: string }>(
    'SELECT count(*)::text AS n FROM sequence_enrollments WHERE sequence_id = $1',
    [id]
  );
  if (enr && Number(enr.n) > 0) {
    return NextResponse.json(
      { ok: false, error: 'sequence has enrollments and cannot be deleted' },
      { status: 409 }
    );
  }
  await q('DELETE FROM sequences WHERE id = $1', [id]);
  return NextResponse.json({ ok: true, deleted: id });
}
