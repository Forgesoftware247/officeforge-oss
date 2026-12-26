import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { isSyncAuthorized } from '@/lib/sync-auth';

// On-demand sync reconciliation (sync hardening pass, 2026-11-04).
// READ-ONLY: every figure here is computed at request time from sync_log,
// external_id_map, and webhook_outbox. No stored aggregates, and this
// endpoint itself never mutates anything — it reports; a human (or a
// POST to /api/sync/retry) acts.
//
// Sections:
// - totals: sync_log counts by status and by direction, plus table totals.
// - failed_entries: 'unmatched' / 'retried_unmatched' rows with no later
//   'matched' / 'retried_matched' row for the same external_id + kind.
//   "Later" means a higher sync_log.seq (monotonic insertion order —
//   uuidv4 ids are random, so (created_at, id) is NOT a valid tiebreaker
//   when two rows share a created_at; QA S-1, 2026-11-04). The joined
//   received row is likewise the highest-seq 'received' row.
// - orphaned_mappings: external_id_map rows whose office_id points at a
//   local record that no longer exists — checked only for kinds with a
//   local table (deal → deals, board_item → board_items, customer /
//   contact → contacts, company → companies). Kinds with no local table
//   (job, estimate, invoice, lead) are Field Oak-side references, not
//   orphans; they are counted separately as external_only_mappings.
// - unlinked_mappings: map rows with office_id NULL (recorded but never
//   linked to a local record — expected for unmatched pushes).
// - duplicate_risks: (a) one external record mapped to several local
//   records; (b) one local record claimed by several external records.
//   Either shape means a later sync could update the wrong record.
// - webhook_outbox: recorded webhook events by event + status (delivery
//   is recorded-only until a peer is connected; see lib/schema.ts).
//
// Auth: demo cookie OR sync API key, same as the push receiver.
export async function GET(req: NextRequest) {
  if (!(await isSyncAuthorized(req))) {
    return NextResponse.json(
      { ok: false, error: 'sync auth required: demo cookie or x-officeforge-sync-key' },
      { status: 401 }
    );
  }
  const totalsByStatus = await q<{ status: string; n: string }>(
    `SELECT status, count(*)::text AS n FROM sync_log GROUP BY status ORDER BY status`
  );
  const totalsByDirection = await q<{ direction: string; n: string }>(
    `SELECT direction, count(*)::text AS n FROM sync_log GROUP BY direction ORDER BY direction`
  );
  const tableTotals = await qOne<Record<string, string>>(
    `SELECT (SELECT count(*)::text FROM sync_log) AS sync_log,
            (SELECT count(*)::text FROM external_id_map) AS external_id_map,
            (SELECT count(*)::text FROM webhook_outbox) AS webhook_outbox`
  );
  const failedEntries = await q(
    `SELECT u.id, u.kind, u.external_id, u.status, u.detail, u.created_at,
            r.id AS received_id, r.attempt_count, r.next_retry_at
     FROM sync_log u
     LEFT JOIN LATERAL (
       SELECT id, attempt_count, next_retry_at FROM sync_log
       WHERE status = 'received' AND external_id = u.external_id AND kind = u.kind
         AND created_at <= u.created_at
       ORDER BY seq DESC LIMIT 1
     ) r ON true
     WHERE u.status IN ('unmatched', 'retried_unmatched')
       AND NOT EXISTS (
         SELECT 1 FROM sync_log m
         WHERE m.external_id = u.external_id AND m.kind = u.kind
           AND m.status IN ('matched', 'retried_matched')
           AND m.seq > u.seq
       )
     ORDER BY u.created_at DESC`
  );
  const orphanedMappings = await q(
    `SELECT office_kind, external_system, external_id, office_id, created_at
     FROM external_id_map m
     WHERE office_id IS NOT NULL AND (
       (office_kind = 'deal' AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.id = m.office_id))
       OR (office_kind = 'board_item' AND NOT EXISTS (SELECT 1 FROM board_items b WHERE b.id = m.office_id))
       OR (office_kind IN ('customer', 'contact') AND NOT EXISTS (SELECT 1 FROM contacts c WHERE c.id = m.office_id))
       OR (office_kind = 'company' AND NOT EXISTS (SELECT 1 FROM companies co WHERE co.id = m.office_id))
     )
     ORDER BY created_at DESC`
  );
  const unlinkedMappings = await q(
    `SELECT office_kind, external_system, external_id, created_at
     FROM external_id_map WHERE office_id IS NULL ORDER BY created_at DESC LIMIT 50`
  );
  const unlinkedCount = await qOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM external_id_map WHERE office_id IS NULL`
  );
  const externalOnlyMappings = await q<{ office_kind: string; n: string }>(
    `SELECT office_kind, count(*)::text AS n FROM external_id_map
     WHERE office_kind NOT IN ('deal', 'board_item', 'customer', 'contact', 'company')
     GROUP BY office_kind ORDER BY office_kind`
  );
  const duplicateExternalToLocal = await q(
    `SELECT external_system, external_id, count(DISTINCT office_id)::text AS office_count,
            array_agg(DISTINCT office_kind) AS kinds
     FROM external_id_map WHERE office_id IS NOT NULL
     GROUP BY external_system, external_id HAVING count(DISTINCT office_id) > 1`
  );
  const duplicateLocalToExternal = await q(
    `SELECT office_kind, office_id, count(*)::text AS mapping_count,
            array_agg(external_system || ':' || external_id) AS externals
     FROM external_id_map WHERE office_id IS NOT NULL
     GROUP BY office_kind, office_id HAVING count(*) > 1`
  );
  const webhookOutbox = await q<{ event: string; status: string; n: string }>(
    `SELECT event, status, count(*)::text AS n FROM webhook_outbox
     GROUP BY event, status ORDER BY event, status`
  );
  return NextResponse.json({
    ok: true,
    totals: {
      by_status: totalsByStatus,
      by_direction: totalsByDirection,
      sync_log: tableTotals?.sync_log ?? '0',
      external_id_map: tableTotals?.external_id_map ?? '0',
      webhook_outbox: tableTotals?.webhook_outbox ?? '0',
    },
    failed_entries: failedEntries,
    orphaned_mappings: orphanedMappings,
    unlinked_mappings: { count: unlinkedCount?.n ?? '0', rows: unlinkedMappings },
    external_only_mappings: externalOnlyMappings,
    duplicate_risks: {
      one_external_to_many_local: duplicateExternalToLocal,
      one_local_to_many_external: duplicateLocalToExternal,
    },
    webhook_outbox: webhookOutbox,
  });
}
