// Shared board helpers (O3). Lives here, not in a route file — Next.js
// route files may only export route handlers.
import { q, qOne } from './db';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BoardColumn = { id: string; key: string; label: string; sort_order: number };
export type BoardItem = {
  id: string;
  board_id: string;
  title: string;
  source_type: string | null;
  source_id: string | null;
  column_key: string;
  position: number;
  due_date: string | null;
  created_at: string;
};
export type Board = { id: string; name: string; created_at: string; columns: BoardColumn[]; items: BoardItem[] };

export const BOARD_ITEM_SELECT = `SELECT bi.id, bi.board_id, bi.title, bi.source_type, bi.source_id,
  bi.column_key, bi.position, bi.due_date, bi.created_at FROM board_items bi`;

// pg parses DATE columns into JS Date objects, but the UI and API contract
// speak YYYY-MM-DD strings. Normalize at every boundary that returns an
// item (getBoard, item POST/PATCH, page.tsx) — a raw Date reaching the
// client component crashes its due_date sort (localeCompare is not a
// function on a Date) and breaks client-component prop serialization.
export function normDueDate(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v === 'string') return v.slice(0, 10) || null;
  return null;
}

export function normItem<T extends { due_date: unknown }>(item: T): Omit<T, 'due_date'> & { due_date: string | null } {
  return { ...item, due_date: normDueDate(item.due_date) };
}

// board_items.position is INT: 2147483647 is the largest legal value.
// Anything at or above 2147483648 must be rejected with a clean 400 by
// item POST/PATCH, never left to overflow into a Postgres 500.
export const MAX_POSITION = 2147483647;

export async function getBoard(id: string): Promise<Board | null> {
  // An invalid UUID in a uuid-typed comparison throws 22P02 inside
  // Postgres (a 500); treat it as "not found" here so every board route
  // answers 404 for a malformed id without each route re-checking.
  if (!UUID_RE.test(id)) return null;
  const board = await qOne<{ id: string; name: string; created_at: string }>(
    'SELECT id, name, created_at FROM boards WHERE id = $1',
    [id]
  );
  if (!board) return null;
  const columns = await q<BoardColumn>(
    'SELECT id, key, label, sort_order FROM board_columns WHERE board_id = $1 ORDER BY sort_order ASC, key ASC',
    [id]
  );
  const rawItems = await q<BoardItem>(
    `${BOARD_ITEM_SELECT} WHERE bi.board_id = $1 ORDER BY bi.position ASC, bi.created_at ASC`,
    [id]
  );
  const items = rawItems.map((i) => normItem(i));
  return { ...board, columns, items };
}

export async function listBoards(): Promise<Board[]> {
  const rows = await q<{ id: string }>('SELECT id FROM boards ORDER BY created_at ASC');
  const boards: Board[] = [];
  for (const row of rows) {
    const board = await getBoard(row.id);
    if (board) boards.push(board);
  }
  return boards;
}

export async function columnExists(boardId: string, key: string): Promise<boolean> {
  const row = await qOne('SELECT key FROM board_columns WHERE board_id = $1 AND key = $2', [boardId, key]);
  return row !== null;
}

export async function firstColumnKey(boardId: string): Promise<string | null> {
  const row = await qOne<{ key: string }>(
    'SELECT key FROM board_columns WHERE board_id = $1 ORDER BY sort_order ASC, key ASC LIMIT 1',
    [boardId]
  );
  return row?.key ?? null;
}

// Next free position at the end of a column (positions are client/server
// assigned ordinals; v0 does no compaction or shifting on move — a move
// with no explicit position appends to the target column's end).
export async function nextPosition(boardId: string, columnKey: string): Promise<number> {
  const row = await qOne<{ m: number | null }>(
    'SELECT COALESCE(MAX(position), -1) + 1 AS m FROM board_items WHERE board_id = $1 AND column_key = $2',
    [boardId, columnKey]
  );
  return row?.m ?? 0;
}

export type DueResult = { ok: true; value: string | null } | { ok: false; error: string };

// due_date must be null/empty (=> NULL) or a real YYYY-MM-DD calendar date.
// A regex alone would accept 2026-02-30, so the components are re-checked
// against a parsed date.
export function parseDueDate(raw: unknown): DueResult {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { ok: false, error: 'due_date must be YYYY-MM-DD or null' };
  }
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return { ok: false, error: 'due_date is not a real calendar date' };
  }
  return { ok: true, value: raw };
}

// Field Oak job status -> board column mapping (O3 sync mirror). A status
// that literally equals one of the board's own column keys wins first, so
// any board's vocabulary works without a code change. The synonym table
// covers the common Field Oak-style statuses; anything else has no mapping
// and the push logs 'unmatched' instead of guessing a column.
const JOB_STATUS_SYNONYMS: Record<string, string> = {
  completed: 'done',
  complete: 'done',
  finished: 'done',
  done: 'done',
  in_progress: 'doing',
  'in-progress': 'doing',
  started: 'doing',
  doing: 'doing',
  scheduled: 'todo',
  pending: 'todo',
  new: 'todo',
  todo: 'todo',
};

export function mapJobStatusToColumn(status: string, columnKeys: string[]): string | null {
  const norm = status.trim().toLowerCase();
  if (columnKeys.includes(norm)) return norm;
  const mapped = JOB_STATUS_SYNONYMS[norm];
  if (mapped && columnKeys.includes(mapped)) return mapped;
  return null;
}
