import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { isSyncAuthorized } from '@/lib/sync-auth';

// Sync status view (O1). Auth mirrors the other sync routes: demo cookie
// OR sync API key (see lib/sync-auth.ts) — this route sits behind the
// /api/sync OPEN_PATH in middleware, so it must enforce auth itself.
export async function GET(req: NextRequest) {
  if (!(await isSyncAuthorized(req))) {
    return NextResponse.json(
      { ok: false, error: 'sync auth required: demo cookie or x-officeforge-sync-key' },
      { status: 401 }
    );
  }
  const counts = await qOne<Record<string, string>>(
    `SELECT (SELECT count(*)::text FROM companies) AS companies,
            (SELECT count(*)::text FROM contacts) AS contacts,
            (SELECT count(*)::text FROM external_id_map) AS mappings,
            (SELECT count(*)::text FROM sync_log) AS sync_events`
  );
  const recent = await q(
    'SELECT direction, kind, external_id, status, detail, created_at FROM sync_log ORDER BY created_at DESC LIMIT 10'
  );
  return NextResponse.json({ ok: true, counts, recent });
}
