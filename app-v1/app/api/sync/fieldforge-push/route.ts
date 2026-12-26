import { NextRequest, NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { isSyncAuthorized } from '@/lib/sync-auth';
import { applyDealValue, applyJobStatus, parsePushAmount } from '@/lib/sync';

// Field Oak → Oak Office receiver (O1, sync-hardening auth 2026-11-04).
// Accepts a Field Oak record event, stores the external-id mapping and
// logs the sync. Auth: the demo passcode cookie OR the SYNC_API_KEY header
// (see lib/sync-auth.ts) — this route is NOT behind the middleware cookie
// redirect, so a machine caller gets a 401 JSON, not a redirect to /unlock.
// The full push body is stored on the 'received' sync_log row (payload
// column) so the on-demand retry endpoint can replay the matching step
// later. 'deal' is an accepted event kind so a deal-value event is not
// rejected while the receiver's own deal map fallback uses office_kind
// 'deal'.
const KINDS = new Set(['job', 'estimate', 'invoice', 'customer', 'lead', 'deal']);

export async function POST(req: NextRequest) {
  if (!(await isSyncAuthorized(req))) {
    return NextResponse.json(
      { ok: false, error: 'sync auth required: demo cookie or x-officeforge-sync-key' },
      { status: 401 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const kind = body.kind;
  const external_id = body.fieldforge_id ?? body.external_id;
  if (!KINDS.has(kind) || typeof external_id !== 'string' || !external_id) {
    return NextResponse.json(
      { ok: false, error: 'kind must be job|estimate|invoice|customer|lead|deal with a fieldforge_id' },
      { status: 400 }
    );
  }
  await q(
    `INSERT INTO external_id_map (office_kind, external_system, external_id)
     VALUES ($1, 'fieldforge', $2)
     ON CONFLICT (office_kind, external_system, external_id) DO NOTHING`,
    [kind, external_id]
  );
  await q(
    'INSERT INTO sync_log (direction, kind, external_id, status, detail, payload) VALUES ($1, $2, $3, $4, $5, $6::jsonb)',
    ['fieldforge->officeforge', kind, external_id, 'received', body.status ?? null, JSON.stringify(body)]
  );
  // O2 deal value link: an event carrying an amount updates the matching
  // deal's amount_cents. Match by deals.external_system/external_id first,
  // then by external_id_map (office_kind 'deal'). Never create a deal here
  // and never silently drop an unmatched event — it gets its own sync_log
  // row. Shared logic lives in lib/sync.ts so retries replay it exactly.
  const amount_cents = parsePushAmount(body);
  let dealMatched: string | null = null;
  if (amount_cents !== null && amount_cents >= 0) {
    const { dealId } = await applyDealValue(external_id, amount_cents, 'matched', 'unmatched', kind);
    dealMatched = dealId;
  }
  // O3 job-status mirror: a job.status_changed push (kind 'job' + status)
  // moves the matching board item's column where a mapping exists. Match
  // by board_items.source_type/source_id first, then by external_id_map
  // (office_kind 'board_item'). NEVER creates a board item here — the O2
  // never-create-on-sync rule applies unchanged — and an unmatched push
  // (no item, or no column mapping for the status) gets its own sync_log
  // row instead of being silently dropped. A push with no status is not a
  // status change, so it moves nothing (the 'received' row above covers it).
  let boardItemMatched: string[] = [];
  if (kind === 'job' && typeof body.status === 'string' && body.status.trim()) {
    const { itemIds } = await applyJobStatus(external_id, body.status, 'matched', 'unmatched');
    boardItemMatched = itemIds;
  }
  return NextResponse.json({ ok: true, kind, external_id, deal_matched: dealMatched, board_item_matched: boardItemMatched });
}
