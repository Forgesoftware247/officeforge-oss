import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { BOARD_ITEM_SELECT, columnExists, firstColumnKey, getBoard, MAX_POSITION, nextPosition, normItem, parseDueDate } from '@/lib/boards';
import { UUID_RE } from '@/lib/tickets';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await getBoard(id);
  if (!board) return NextResponse.json({ ok: false, error: 'board not found' }, { status: 404 });
  return NextResponse.json({ ok: true, items: board.items });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await getBoard(id);
  if (!board) return NextResponse.json({ ok: false, error: 'board not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title) return NextResponse.json({ ok: false, error: 'title required' }, { status: 400 });

  // Generic source shape: source_id without a source_type is ambiguous, and
  // a source_type outside job|deal|ticket is rejected — the CHECK
  // constraint would 500 otherwise, so validate here for a clean 400.
  // O4 adds 'ticket' (board_items CHECK migrated in SCHEMA_SQL); still no
  // ticket->board auto-mirroring — items are created explicitly only.
  const source_type =
    body.source_type === undefined || body.source_type === null || body.source_type === ''
      ? null
      : body.source_type;
  if (source_type !== null && source_type !== 'job' && source_type !== 'deal' && source_type !== 'ticket') {
    return NextResponse.json({ ok: false, error: "source_type must be 'job', 'deal' or 'ticket'" }, { status: 400 });
  }
  const source_id =
    body.source_id === undefined || body.source_id === null || body.source_id === ''
      ? null
      : String(body.source_id).trim();
  if (source_id !== null && !source_id) {
    return NextResponse.json({ ok: false, error: 'source_id must be non-empty when given' }, { status: 400 });
  }
  if (source_id !== null && source_type === null) {
    return NextResponse.json({ ok: false, error: 'source_type required with source_id' }, { status: 400 });
  }
  // Ticket sources are internal Oak Office ids, so they must actually
  // exist — unlike job sources, which stay opaque per O3 precedent
  // (deal validation left as-is). A malformed UUID cannot match a
  // uuid-typed column, so 400 it here instead of letting Postgres 500.
  if (source_type === 'ticket' && source_id !== null) {
    const exists = UUID_RE.test(source_id)
      ? await qOne('SELECT id FROM tickets WHERE id = $1', [source_id])
      : null;
    if (!exists) {
      return NextResponse.json({ ok: false, error: 'unknown ticket source_id' }, { status: 400 });
    }
  }

  let column_key: string;
  if (body.column_key === undefined || body.column_key === null || body.column_key === '') {
    column_key = (await firstColumnKey(id)) ?? '';
    if (!column_key) {
      return NextResponse.json({ ok: false, error: 'board has no columns' }, { status: 400 });
    }
  } else {
    column_key = String(body.column_key);
    if (!(await columnExists(id, column_key))) {
      return NextResponse.json(
        { ok: false, error: `unknown column_key for this board: ${column_key}` },
        { status: 400 }
      );
    }
  }

  let position: number;
  if (body.position === undefined || body.position === null || body.position === '') {
    position = await nextPosition(id, column_key);
  } else {
    position = Number(body.position);
    if (!Number.isInteger(position) || position < 0 || position > MAX_POSITION) {
      return NextResponse.json({ ok: false, error: `position must be a non-negative integer no greater than ${MAX_POSITION}` }, { status: 400 });
    }
  }

  const due = parseDueDate(body.due_date);
  if (!due.ok) return NextResponse.json({ ok: false, error: due.error }, { status: 400 });

  type ItemRow = { id: string; board_id: string; title: string; source_type: string | null; source_id: string | null; column_key: string; position: number; due_date: unknown; created_at: string };
  const rows = await q<ItemRow>(
    `INSERT INTO board_items (board_id, title, source_type, source_id, column_key, position, due_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, board_id, title, source_type, source_id, column_key, position, due_date, created_at`,
    [id, title, source_type, source_id, column_key, position, due.value]
  );
  const item = normItem(rows[0]);
  // Identity mapping (O2 deal pattern): a sourced item gets an
  // external_id_map row so the sync receiver's map fallback can find it.
  // A bare source_id is treated as a Field Oak id, matching the seed.
  // Ticket sources are SKIPPED: a ticket id is an internal Oak Office
  // id, not a Field Oak external id, so recording it under
  // ('board_item', 'fieldforge', ticket-id) would pollute the map and
  // could collide with a real Field Oak id.
  if (source_id !== null && source_type !== 'ticket') {
    await q(
      `INSERT INTO external_id_map (office_kind, external_system, external_id, office_id)
       VALUES ('board_item', 'fieldforge', $1, $2)
       ON CONFLICT (office_kind, external_system, external_id) DO NOTHING`,
      [source_id, item.id]
    );
  }
  return NextResponse.json({ ok: true, item });
}
