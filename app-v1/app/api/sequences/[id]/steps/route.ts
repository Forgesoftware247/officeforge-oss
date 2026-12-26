import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import {
  CHANNELS, EXIT_CONDITIONS, parseNonNegInt, sequenceExists, UUID_RE,
} from '@/lib/sequences';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id) || !(await sequenceExists(id))) {
    return NextResponse.json({ ok: false, error: 'sequence not found' }, { status: 404 });
  }
  const steps = await q(
    `SELECT id, sequence_id, step_order, channel, delay_days, template, exit_condition, created_at
     FROM sequence_steps WHERE sequence_id = $1 ORDER BY step_order ASC, created_at ASC`,
    [id]
  );
  return NextResponse.json({ ok: true, steps });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id) || !(await sequenceExists(id))) {
    return NextResponse.json({ ok: false, error: 'sequence not found' }, { status: 404 });
  }
  const body = await req.json().catch(() => ({}));
  // Validate EVERYTHING before the insert: no partial mutation on a 400.
  const channel = typeof body.channel === 'string' ? body.channel : 'email';
  if (!(CHANNELS as readonly string[]).includes(channel)) {
    return NextResponse.json(
      { ok: false, error: `channel must be one of: ${CHANNELS.join(', ')}` },
      { status: 400 }
    );
  }
  const delay = parseNonNegInt(body.delay_days, 'delay_days');
  if (!delay.ok) return NextResponse.json({ ok: false, error: delay.error }, { status: 400 });
  const order = parseNonNegInt(body.step_order, 'step_order');
  if (!order.ok) return NextResponse.json({ ok: false, error: order.error }, { status: 400 });
  const exit_condition =
    body.exit_condition === undefined || body.exit_condition === null || body.exit_condition === ''
      ? null
      : body.exit_condition;
  if (
    exit_condition !== null &&
    (typeof exit_condition !== 'string' ||
      !(EXIT_CONDITIONS as readonly string[]).includes(exit_condition))
  ) {
    return NextResponse.json(
      { ok: false, error: `exit_condition must be one of: ${EXIT_CONDITIONS.join(', ')} or null` },
      { status: 400 }
    );
  }
  const template =
    typeof body.template === 'string' && body.template.trim() ? body.template.trim() : null;
  // step_order omitted => append after the current max (no silent
  // reorder of existing steps; explicit step_order still wins).
  let step_order = order.value;
  if (step_order === null) {
    const max = await qOne<{ m: number | null }>(
      'SELECT max(step_order)::int AS m FROM sequence_steps WHERE sequence_id = $1',
      [id]
    );
    step_order = (max?.m ?? -1) + 1;
  }
  const rows = await q<{ id: string }>(
    `INSERT INTO sequence_steps (sequence_id, step_order, channel, delay_days, template, exit_condition)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [id, step_order, channel, delay.value ?? 0, template, exit_condition]
  );
  const step = await qOne(
    `SELECT id, sequence_id, step_order, channel, delay_days, template, exit_condition, created_at
     FROM sequence_steps WHERE id = $1`,
    [rows[0].id]
  );
  return NextResponse.json({ ok: true, step });
}
