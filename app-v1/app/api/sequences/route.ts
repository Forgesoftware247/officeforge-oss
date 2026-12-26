import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';

export async function GET() {
  const rows = await q(
    `SELECT s.id, s.name, s.description, s.created_at,
            (SELECT count(*)::int FROM sequence_steps st WHERE st.sequence_id = s.id) AS step_count,
            (SELECT count(*)::int FROM sequence_enrollments en WHERE en.sequence_id = s.id) AS enrollment_count
     FROM sequences s ORDER BY s.created_at ASC`
  );
  return NextResponse.json({ ok: true, sequences: rows });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim()
      : null;
  // Duplicate-name guard: sequence names are the human key in the list
  // view, so an exact (case-insensitive) duplicate is a 409, not a
  // second row the user cannot tell apart.
  const dup = await qOne<{ id: string }>(
    'SELECT id FROM sequences WHERE lower(name) = lower($1) LIMIT 1',
    [name]
  );
  if (dup) {
    return NextResponse.json(
      { ok: false, error: 'sequence with this name already exists', sequence_id: dup.id },
      { status: 409 }
    );
  }
  const rows = await q<{ id: string }>(
    'INSERT INTO sequences (name, description) VALUES ($1, $2) RETURNING id',
    [name, description]
  );
  const sequence = await qOne(
    `SELECT s.id, s.name, s.description, s.created_at, 0 AS step_count, 0 AS enrollment_count
     FROM sequences s WHERE s.id = $1`,
    [rows[0].id]
  );
  return NextResponse.json({ ok: true, sequence });
}
