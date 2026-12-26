import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { columnExists, MAX_POSITION, nextPosition, normItem, parseDueDate, UUID_RE } from '@/lib/boards';

type Ctx = { params: Promise<{ id: string; itemId: string }> };

async function findItem(boardId: string, itemId: string) {
  // Malformed UUIDs in uuid-typed comparisons throw 22P02 (a 500); both
  // ids are validated so a bad id answers 404 like a missing item.
  if (!UUID_RE.test(boardId) || !UUID_RE.test(itemId)) return null;
  return qOne<{ id: string; column_key: string }>(
    'SELECT id, column_key FROM board_items WHERE id = $1 AND board_id = $2',
    [itemId, boardId]
  );
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { id, itemId } = await params;
  const existing = await findItem(id, itemId);
  // Board mismatch and missing item are both 404: never confirm an item
  // exists on another board.
  if (!existing) return NextResponse.json({ ok: false, error: 'board item not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  // source_type / source_id are the item's identity link: immutable after
  // creation. Reject explicitly instead of silently dropping the fields
  // (which previously fell through to 'nothing to update').
  if (body.source_type !== undefined || body.source_id !== undefined) {
    return NextResponse.json(
      { ok: false, error: 'source_type and source_id are immutable and cannot be changed' },
      { status: 400 }
    );
  }

  const sets: string[] = [];
  const values: unknown[] = [];
  let n = 1;
  const add = (clause: string, value: unknown) => {
    sets.push(`${clause} = $${n}`);
    values.push(value);
    n += 1;
  };

  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return NextResponse.json({ ok: false, error: 'title required' }, { status: 400 });
    }
    add('title', body.title.trim());
  }

  // Move/reorder: a column change with no explicit position appends to the
  // target column's end; an explicit position is used as given. v0 does no
  // compaction or shifting of neighbours.
  let targetColumn = existing.column_key;
  if (body.column_key !== undefined && body.column_key !== null && body.column_key !== '') {
    targetColumn = String(body.column_key);
    if (!(await columnExists(id, targetColumn))) {
      return NextResponse.json(
        { ok: false, error: `unknown column_key for this board: ${targetColumn}` },
        { status: 400 }
      );
    }
    add('column_key', targetColumn);
  }
  if (body.position !== undefined && body.position !== null && body.position !== '') {
    const position = Number(body.position);
    if (!Number.isInteger(position) || position < 0 || position > MAX_POSITION) {
      return NextResponse.json({ ok: false, error: `position must be a non-negative integer no greater than ${MAX_POSITION}` }, { status: 400 });
    }
    add('position', position);
  } else if (targetColumn !== existing.column_key) {
    add('position', await nextPosition(id, targetColumn));
  }

  if (body.due_date !== undefined) {
    const due = parseDueDate(body.due_date);
    if (!due.ok) return NextResponse.json({ ok: false, error: due.error }, { status: 400 });
    add('due_date', due.value);
  }

  if (sets.length === 0) {
    return NextResponse.json({ ok: false, error: 'nothing to update' }, { status: 400 });
  }
  await q(`UPDATE board_items SET ${sets.join(', ')} WHERE id = $${n}`, [...values, itemId]);
  type ItemRow = { id: string; board_id: string; title: string; source_type: string | null; source_id: string | null; column_key: string; position: number; due_date: unknown; created_at: string };
  const updatedRaw = await qOne<ItemRow>(
    `SELECT id, board_id, title, source_type, source_id, column_key, position, due_date, created_at
     FROM board_items WHERE id = $1`,
    [itemId]
  );
  return NextResponse.json({ ok: true, item: updatedRaw ? normItem(updatedRaw) : null });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { id, itemId } = await params;
  const existing = await findItem(id, itemId);
  if (!existing) return NextResponse.json({ ok: false, error: 'board item not found' }, { status: 404 });
  await q('DELETE FROM board_items WHERE id = $1', [itemId]);
  // Drop the item's identity-map rows so a later sync push for the same
  // source id logs 'unmatched' (no item) instead of hitting a stale map.
  await q(
    `DELETE FROM external_id_map WHERE office_kind = 'board_item' AND office_id = $1`,
    [itemId]
  );
  return NextResponse.json({ ok: true, deleted: itemId });
}
