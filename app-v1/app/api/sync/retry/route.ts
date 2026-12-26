import { NextRequest, NextResponse } from 'next/server';
import { q, qOne, qRowCount } from '@/lib/db';
import { isSyncAuthorized } from '@/lib/sync-auth';
import { applyDealValue, applyJobStatus, parsePushAmount } from '@/lib/sync';

// On-demand sync retry (sync hardening pass, 2026-11-04). There is NO
// scheduler, cron worker, or background job in Oak Office — that was
// deliberately deferred in O7 — so a failed sync is retried only when
// someone (or a future caller) POSTs here.
//
// How it works:
// - The push receiver stores the full push body on its 'received'
//   sync_log row (payload column). A retry replays the MATCHING step
//   from that stored payload through the same lib/sync.ts functions the
//   receiver uses — never a second implementation.
// - Only failed entries are retryable: the payload must carry replayable
//   data (an amount, or a job status) and the latest outcome for that
//   external record must not already be matched.
// - Attempt cap: 5 total attempts (1 original push + 4 retries) PER
//   RECEIVED sync_log ROW. Re-pushing the same external_id + kind
//   creates a new received row with a fresh allowance, so the cap is
//   per entry, not per external record. Past the cap the entry is dead
//   — it stays visible in the log and in the reconciliation report, and
//   a human must fix the underlying mapping.
// - Backoff is a next-eligible timestamp, not a timer: after each retry,
//   next_retry_at = now + min(2^attempt_count, 60) minutes. A retry
//   before that timestamp is rejected with 409 unless { force: true }.
// - A retry NEVER duplicates a record: matching is matched-update-only
//   (O2 rule) and the external_id_map upsert is ON CONFLICT DO NOTHING,
//   so replaying the same push twice updates the same row or logs
//   'already in column' — it never inserts a second deal or board item.
//   (This is the sync-replay guarantee; ticket POST is a separate,
//   transactional write — see app/api/tickets/route.ts.)
// - Retry outcomes are logged as 'retried_matched' / 'retried_unmatched'
//   (distinct from the push receiver's 'matched' / 'unmatched') and the
//   original received row's attempt_count / last_error / next_retry_at
//   are updated, so the retry history is visible in one place.
//
// Auth: demo cookie OR sync API key, same as the push receiver.
const MAX_ATTEMPTS = 5;
const OUTCOME_STATUSES = ['matched', 'unmatched', 'retried_matched', 'retried_unmatched'];

type ReceivedRow = {
  id: string;
  kind: string;
  external_id: string | null;
  payload: Record<string, unknown> | null;
  attempt_count: number;
  next_retry_at: string | null;
};

export async function POST(req: NextRequest) {
  if (!(await isSyncAuthorized(req))) {
    return NextResponse.json(
      { ok: false, error: 'sync auth required: demo cookie or x-officeforge-sync-key' },
      { status: 401 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const force = body.force === true;
  let received: ReceivedRow | null = null;
  if (typeof body.sync_log_id === 'string' && body.sync_log_id) {
    received = await qOne<ReceivedRow>(
      `SELECT id, kind, external_id, payload, attempt_count, next_retry_at
       FROM sync_log WHERE id = $1`,
      [body.sync_log_id]
    );
    if (!received) return NextResponse.json({ ok: false, error: 'sync_log row not found' }, { status: 404 });
    if (received.payload === null) {
      return NextResponse.json(
        { ok: false, error: 'that sync_log row carries no stored payload to replay' },
        { status: 409 }
      );
    }
  } else if (typeof body.external_id === 'string' && body.external_id && typeof body.kind === 'string' && body.kind) {
    received = await qOne<ReceivedRow>(
      `SELECT id, kind, external_id, payload, attempt_count, next_retry_at
       FROM sync_log
       WHERE status = 'received' AND external_id = $1 AND kind = $2 AND payload IS NOT NULL
       ORDER BY seq DESC LIMIT 1`,
      [body.external_id, body.kind]
    );
    if (!received) {
      return NextResponse.json(
        { ok: false, error: 'no received sync entry with a stored payload for that external_id + kind' },
        { status: 404 }
      );
    }
  } else {
    return NextResponse.json(
      { ok: false, error: 'provide sync_log_id, or external_id + kind' },
      { status: 400 }
    );
  }
  const payload = received.payload ?? {};
  const external_id = received.external_id;
  if (!external_id) {
    return NextResponse.json({ ok: false, error: 'received row has no external_id' }, { status: 409 });
  }
  // Already matched? The latest outcome row for this external record
  // under the SAME event kind wins. "Latest" means the highest
  // sync_log.seq (monotonic insertion order — uuidv4 ids are random, so
  // (created_at, id) is NOT a valid tiebreaker; QA S-1, 2026-11-04).
  // Outcome rows are always written after their received row, so
  // excluding the received row itself is enough — a 'received' row is
  // never an outcome row. Kind-scoped because one external_id can appear
  // under several event kinds, e.g. a deal-value 'estimate' event and a
  // job-status 'job' event for the same Field Oak record.)
  const latestOutcome = await qOne<{ status: string }>(
    `SELECT status FROM sync_log
     WHERE external_id = $1 AND kind = $2 AND status = ANY($3::text[])
       AND id <> $4
     ORDER BY seq DESC LIMIT 1`,
    [external_id, received.kind, OUTCOME_STATUSES, received.id]
  );
  if (latestOutcome && (latestOutcome.status === 'matched' || latestOutcome.status === 'retried_matched')) {
    return NextResponse.json(
      { ok: false, error: 'already matched — nothing to retry', sync_log_id: received.id },
      { status: 409 }
    );
  }
  // Replayable data? A receipt with neither an amount nor a job status had
  // nothing to match in the first place, so there is nothing to retry.
  const amount_cents = parsePushAmount(payload);
  const hasAmount = amount_cents !== null && amount_cents >= 0;
  const hasJobStatus =
    received.kind === 'job' && typeof payload.status === 'string' && payload.status.trim() !== '';
  if (!hasAmount && !hasJobStatus) {
    return NextResponse.json(
      { ok: false, error: 'entry carries no replayable data (no amount, no job status)', sync_log_id: received.id },
      { status: 409 }
    );
  }
  if (received.attempt_count >= MAX_ATTEMPTS) {
    return NextResponse.json(
      { ok: false, error: `attempt cap reached (${MAX_ATTEMPTS} total attempts for this received entry)`, sync_log_id: received.id },
      { status: 409 }
    );
  }
  if (!force && received.next_retry_at && new Date(received.next_retry_at).getTime() > Date.now()) {
    return NextResponse.json(
      { ok: false, error: 'not yet eligible for retry', next_retry_at: received.next_retry_at, sync_log_id: received.id },
      { status: 409 }
    );
  }
  // Replay through the exact same matching functions as the receiver.
  const outcomes: { type: string; matched: boolean; detail: string }[] = [];
  let dealMatched: string | null = null;
  let boardItemMatched: string[] = [];
  if (hasAmount) {
    const { dealId, outcome } = await applyDealValue(
      external_id,
      amount_cents as number,
      'retried_matched',
      'retried_unmatched',
      received.kind
    );
    dealMatched = dealId;
    outcomes.push({ type: 'deal_value', matched: outcome.matched, detail: outcome.detail });
  }
  if (hasJobStatus) {
    const { itemIds, outcomes: jobOutcomes } = await applyJobStatus(
      external_id,
      payload.status as string,
      'retried_matched',
      'retried_unmatched'
    );
    boardItemMatched = itemIds;
    for (const o of jobOutcomes) outcomes.push({ type: 'job_status', matched: o.matched, detail: o.detail });
  }
  const newAttemptCount = received.attempt_count + 1;
  const failedDetails = outcomes.filter((o) => !o.matched).map((o) => o.detail);
  const backoffMinutes = Math.min(Math.pow(2, newAttemptCount), 60);
  const updated = await qRowCount(
    `UPDATE sync_log
     SET attempt_count = $2,
         last_error = $3,
         next_retry_at = now() + ($4 || ' minutes')::interval
     WHERE id = $1`,
    [
      received.id,
      newAttemptCount,
      failedDetails.length > 0 ? failedDetails.join('; ') : null,
      String(backoffMinutes),
    ]
  );
  if (updated !== 1) {
    return NextResponse.json({ ok: false, error: 'received row vanished during retry' }, { status: 409 });
  }
  const row = await qOne<{ next_retry_at: string }>(
    'SELECT next_retry_at FROM sync_log WHERE id = $1',
    [received.id]
  );
  return NextResponse.json({
    ok: true,
    sync_log_id: received.id,
    external_id,
    kind: received.kind,
    attempt_count: newAttemptCount,
    max_attempts: MAX_ATTEMPTS,
    next_retry_at: row?.next_retry_at ?? null,
    deal_matched: dealMatched,
    board_item_matched: boardItemMatched,
    outcomes,
  });
}
