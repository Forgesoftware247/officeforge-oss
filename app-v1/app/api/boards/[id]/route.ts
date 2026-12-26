import { NextRequest, NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { getBoard } from '@/lib/boards';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await getBoard(id);
  if (!board) return NextResponse.json({ ok: false, error: 'board not found' }, { status: 404 });
  return NextResponse.json({ ok: true, board });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await getBoard(id);
  if (!board) return NextResponse.json({ ok: false, error: 'board not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (typeof body.name !== 'string' || !body.name.trim()) {
    return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
  }
  await q('UPDATE boards SET name = $1 WHERE id = $2', [body.name.trim(), id]);
  const updated = await getBoard(id);
  return NextResponse.json({ ok: true, board: updated });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const board = await getBoard(id);
  if (!board) return NextResponse.json({ ok: false, error: 'board not found' }, { status: 404 });
  // Columns + items cascade via ON DELETE CASCADE; map rows do not (they
  // point at items by id with no FK), so clear them explicitly to avoid
  // stale sync mappings for deleted items.
  await q(
    `DELETE FROM external_id_map WHERE office_kind = 'board_item'
     AND office_id IN (SELECT id FROM board_items WHERE board_id = $1)`,
    [id]
  );
  await q('DELETE FROM boards WHERE id = $1', [id]);
  return NextResponse.json({ ok: true, deleted: id });
}
