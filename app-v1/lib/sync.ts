// Shared Field Oak → Oak Office sync matching (sync hardening pass,
// 2026-11-04). Used by BOTH the push receiver (/api/sync/fieldforge-push)
// and the on-demand retry endpoint (/api/sync/retry), so a retry replays
// exactly the same matching logic as the original push — never a second
// implementation that could drift.
//
// Matched-update-only rule (O2, unchanged): a sync NEVER creates a deal
// or a board item. It updates a record that already exists, matched by
// the deal's external_system/external_id columns first, then by
// external_id_map (office_kind 'deal' / 'board_item'). An unmatched push
// gets its own sync_log row instead of being silently dropped.
//
// The caller supplies the outcome status strings: the push receiver logs
// 'matched'/'unmatched'; the retry endpoint logs 'retried_matched'/
// 'retried_unmatched' so retries are distinguishable in the sync log and
// in the reconciliation report. The human-readable detail text is kept
// identical between the two paths apart from the caller's prefix.

import { q, qRowCount } from './db';
import { mapJobStatusToColumn, nextPosition } from './boards';

// Same Number() coercion convention as the O2 push receiver: amount_cents
// wins, else amount (dollars) * 100. Returns null when no amount carried.
export function parsePushAmount(body: Record<string, unknown>): number | null {
  const raw =
    body.amount_cents ??
    (body.amount !== undefined && body.amount !== null ? Number(body.amount) * 100 : null);
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export type SyncOutcome = { matched: boolean; detail: string };

async function logSync(
  kind: string,
  external_id: string,
  status: string,
  detail: string
): Promise<void> {
  await q(
    'INSERT INTO sync_log (direction, kind, external_id, status, detail) VALUES ($1, $2, $3, $4, $5)',
    ['fieldforge->officeforge', kind, external_id, status, detail]
  );
}

// Deal-value link: update the matching deal's amount_cents. Returns the
// matched deal id (or null) plus the outcome written to sync_log.
export async function applyDealValue(
  external_id: string,
  amount_cents: number,
  statusMatched: string,
  statusUnmatched: string,
  // Log kind: the push receiver logs the deal outcome under the event's
  // own kind (e.g. an 'estimate' event carrying an amount), preserving
  // the pre-hardening log shape. Callers that replay from a stored
  // received row pass that row's kind.
  logKind = 'deal'
): Promise<{ dealId: string | null; outcome: SyncOutcome }> {
  const direct = await q<{ id: string }>(
    `SELECT id FROM deals WHERE external_system = 'fieldforge' AND external_id = $1 LIMIT 1`,
    [external_id]
  );
  let dealId: string | null = direct[0]?.id ?? null;
  if (!dealId) {
    const mapped = await q<{ office_id: string | null }>(
      `SELECT office_id FROM external_id_map
       WHERE office_kind = 'deal' AND external_system = 'fieldforge' AND external_id = $1
         AND office_id IS NOT NULL LIMIT 1`,
      [external_id]
    );
    dealId = mapped[0]?.office_id ?? null;
  }
  if (!dealId) {
    const detail = `no deal for amount_cents=${Math.round(amount_cents)}`;
    await logSync(logKind, external_id, statusUnmatched, detail);
    return { dealId: null, outcome: { matched: false, detail } };
  }
  // 'matched' only when exactly 1 deal row was updated. A map row that
  // points at a deleted deal (or any other 0-row update) is a stale
  // mapping and must log 'unmatched', not a false-positive 'matched'.
  const updated = await qRowCount('UPDATE deals SET amount_cents = $2 WHERE id = $1', [
    dealId,
    Math.round(amount_cents),
  ]);
  if (updated === 1) {
    const detail = `deal ${dealId} amount_cents=${Math.round(amount_cents)}`;
    await logSync(logKind, external_id, statusMatched, detail);
    return { dealId, outcome: { matched: true, detail } };
  }
  const detail = `stale mapping: deal ${dealId} not found (${updated} rows updated)`;
  await logSync(logKind, external_id, statusUnmatched, detail);
  return { dealId: null, outcome: { matched: false, detail } };
}

// Job-status mirror: move matching board items to the column mapped from
// the Field Oak job status. Match by board_items.source_type/source_id
// first, then by external_id_map (office_kind 'board_item'). NEVER creates
// a board item. A push with no status is not a status change and moves
// nothing (the caller handles that case before calling here).
export async function applyJobStatus(
  external_id: string,
  rawStatus: string,
  statusMatched: string,
  statusUnmatched: string
): Promise<{ itemIds: string[]; outcomes: SyncOutcome[] }> {
  const status = rawStatus.trim();
  const itemIds: string[] = [];
  const outcomes: SyncOutcome[] = [];
  let items = await q<{ id: string; board_id: string; column_key: string }>(
    `SELECT id, board_id, column_key FROM board_items
     WHERE source_type = 'job' AND source_id = $1`,
    [external_id]
  );
  if (items.length === 0) {
    const mapped = await q<{ office_id: string | null }>(
      `SELECT office_id FROM external_id_map
       WHERE office_kind = 'board_item' AND external_system = 'fieldforge' AND external_id = $1
         AND office_id IS NOT NULL`,
      [external_id]
    );
    const ids = mapped.map((m) => m.office_id).filter((v): v is string => v !== null);
    if (ids.length > 0) {
      items = await q<{ id: string; board_id: string; column_key: string }>(
        `SELECT id, board_id, column_key FROM board_items WHERE id = ANY($1::uuid[])`,
        [ids]
      );
    }
  }
  if (items.length === 0) {
    const detail = `no board item for job status=${status}`;
    await logSync('job', external_id, statusUnmatched, detail);
    return { itemIds, outcomes: [{ matched: false, detail }] };
  }
  for (const item of items) {
    const columns = await q<{ key: string }>(
      'SELECT key FROM board_columns WHERE board_id = $1',
      [item.board_id]
    );
    const target = mapJobStatusToColumn(status, columns.map((c) => c.key));
    if (!target) {
      const detail = `no column mapping for job status=${status} (board_item ${item.id})`;
      await logSync('job', external_id, statusUnmatched, detail);
      outcomes.push({ matched: false, detail });
      continue;
    }
    if (target === item.column_key) {
      // Idempotent re-push: the item already sits in the target column.
      // Still log the outcome so it is visible, not just implied.
      const detail = `board_item ${item.id} already in column ${target} (job status=${status})`;
      await logSync('job', external_id, statusMatched, detail);
      itemIds.push(item.id);
      outcomes.push({ matched: true, detail });
      continue;
    }
    // Sync-driven move mirrors manual-move semantics: an item moving
    // columns appends at the target column's end (nextPosition), rather
    // than keeping its old column's ordinal.
    const targetPosition = await nextPosition(item.board_id, target);
    const updated = await qRowCount('UPDATE board_items SET column_key = $2, position = $3 WHERE id = $1', [
      item.id,
      target,
      targetPosition,
    ]);
    if (updated === 1) {
      const detail = `board_item ${item.id} column ${item.column_key}->${target} (job status=${status})`;
      await logSync('job', external_id, statusMatched, detail);
      itemIds.push(item.id);
      outcomes.push({ matched: true, detail });
    } else {
      const detail = `stale mapping: board_item ${item.id} not found`;
      await logSync('job', external_id, statusUnmatched, detail);
      outcomes.push({ matched: false, detail });
    }
  }
  return { itemIds, outcomes };
}
