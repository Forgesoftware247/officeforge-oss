// GET /api/health — version, commit, and whether the office tables exist.
// Read-only. Always 200: a missing table, a down database, or no DATABASE_URL sets degraded.
import { NextResponse } from 'next/server';
import { appCommit, appVersion } from '@/lib/app-release.mjs';
import { isDatabaseConfigured, withReadOnly } from '@/lib/db';
import { HEALTH_OBJECT_SQL, REQUIRED_DB_OBJECTS, buildHealthReport } from '@/lib/health.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'cache-control': 'no-store' };

function safeCode(e: unknown): string | undefined {
  if (!e || typeof e !== 'object' || !('code' in e)) return undefined;
  const code = String((e as { code?: unknown }).code ?? '');
  return /^[A-Z0-9_]{2,15}$/.test(code) ? code : undefined;
}

export async function GET() {
  const version = appVersion();
  const commit = appCommit();
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      buildHealthReport({ version, commit, database: 'unavailable', present: [] }),
      { status: 200, headers: NO_STORE },
    );
  }
  try {
    const present = await withReadOnly(async (c) => {
      const r = await c.query(HEALTH_OBJECT_SQL, [REQUIRED_DB_OBJECTS.map((obj: { name: string }) => obj.name)]);
      return r.rows.map((row: { name?: unknown }) => String(row.name));
    });
    return NextResponse.json(
      buildHealthReport({ version, commit, database: 'ok', present }),
      { status: 200, headers: NO_STORE },
    );
  } catch (e) {
    const code = safeCode(e);
    console.error(JSON.stringify({ source: 'of.health', database: 'unavailable', ...(code ? { code } : {}) }));
    return NextResponse.json(
      buildHealthReport({ version, commit, database: 'unavailable', present: [] }),
      { status: 200, headers: NO_STORE },
    );
  }
}
