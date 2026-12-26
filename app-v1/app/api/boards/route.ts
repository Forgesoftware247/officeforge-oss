import { NextRequest, NextResponse } from 'next/server';
import { withTx } from '@/lib/db';
import { listBoards } from '@/lib/boards';

export async function GET() {
  const boards = await listBoards();
  return NextResponse.json({ ok: true, boards });
}

const KEY_RE = /^[a-zA-Z0-9_-]+$/;
const DEFAULT_COLUMNS = [
  { key: 'todo', label: 'To Do' },
  { key: 'doing', label: 'Doing' },
  { key: 'done', label: 'Done' },
];

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });

  let columns = DEFAULT_COLUMNS;
  if (body.columns !== undefined) {
    if (!Array.isArray(body.columns) || body.columns.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'columns must be a non-empty array when given' },
        { status: 400 }
      );
    }
    const seen = new Set<string>();
    const parsed: { key: string; label: string }[] = [];
    for (const c of body.columns) {
      const key = typeof c?.key === 'string' ? c.key.trim() : '';
      if (!key || !KEY_RE.test(key)) {
        return NextResponse.json(
          { ok: false, error: 'each column needs a key of letters, digits, _ or -' },
          { status: 400 }
        );
      }
      if (seen.has(key)) {
        return NextResponse.json({ ok: false, error: `duplicate column key: ${key}` }, { status: 400 });
      }
      seen.add(key);
      parsed.push({ key, label: typeof c?.label === 'string' && c.label.trim() ? c.label.trim() : key });
    }
    columns = parsed;
  }

  // Board + columns insert in ONE transaction: a failed column insert
  // must not leave a column-less board behind.
  const board = await withTx(async (txq) => {
    const rows = await txq<{ id: string; name: string; created_at: string }>(
      'INSERT INTO boards (name) VALUES ($1) RETURNING id, name, created_at',
      [name]
    );
    const createdBoard = rows[0];
    for (let i = 0; i < columns.length; i += 1) {
      await txq(
        'INSERT INTO board_columns (board_id, key, label, sort_order) VALUES ($1, $2, $3, $4)',
        [createdBoard.id, columns[i].key, columns[i].label, i + 1]
      );
    }
    const created = await txq(
      'SELECT id, key, label, sort_order FROM board_columns WHERE board_id = $1 ORDER BY sort_order ASC',
      [createdBoard.id]
    );
    return { ...createdBoard, columns: created, items: [] };
  });
  return NextResponse.json({ ok: true, board });
}
