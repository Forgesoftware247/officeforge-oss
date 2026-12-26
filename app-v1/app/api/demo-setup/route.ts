import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { SCHEMA_SQL, DEAL_STAGES_SQL, BOARD_SEED_SQL, TICKET_STAGES_SQL, TICKET_SEED_SQL, SEQUENCE_SEED_SQL, MARKETING_SEED_SQL, ACTIVITY_SEED_SQL, SEED_SQL } from '@/lib/schema';
import { isDemoSetupEnabled } from '@/lib/demo-setup-flag.mjs';
import { clientIp, passcodeLimiter, passwordsMatch } from '@/lib/passcode.mjs';

function limited(retryAfterSec: number) {
  return NextResponse.json(
    { ok: false, error: 'too many attempts', retryAfter: retryAfterSec },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
  );
}

export async function POST(req: NextRequest) {
  // Off unless OF_DEMO_SETUP is explicitly on. Never set that on the
  // shared demo / production project — this route applies schema and seed
  // to DATABASE_URL.
  if (!isDemoSetupEnabled()) {
    return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });
  }
  const ip = clientIp(req);
  const pre = passcodeLimiter.check(ip);
  if (!pre.ok) return limited(pre.retryAfterSec);
  if (!passwordsMatch(req.headers.get('x-office-passcode'), process.env.OFFICE_DEMO_PASSWORD)) {
    const after = passcodeLimiter.recordFailure(ip);
    if (!after.ok) return limited(after.retryAfterSec);
    return NextResponse.json({ ok: false, error: 'bad passcode' }, { status: 401 });
  }
  passcodeLimiter.recordSuccess(ip);
  try {
    await q(SCHEMA_SQL);
  // Deal stages are upserted on EVERY run, independent of the
  // companies-empty check below: an upgraded database must never be left
  // with a missing stage set. The companies-empty check gates ONLY the
  // companies/contacts seed that follows it.
  await q(DEAL_STAGES_SQL);
  // O3 board seed, same unconditional pattern: an upgraded database must
  // never be left without the demo board.
  await q(BOARD_SEED_SQL);
  const existing = await qOne<{ n: string }>('SELECT count(*)::text AS n FROM companies');
  const alreadyInitialized = existing !== null && Number(existing.n) > 0;
  if (!alreadyInitialized) await q(SEED_SQL);
  // O4 ticket stages + seed, same unconditional pattern as stages/boards
  // above — but AFTER the companies seed: tickets carry company/contact
  // FKs, so on a fresh database this must run after SEED_SQL populates
  // them (on an upgraded database it is a no-op for existing ids).
  await q(TICKET_STAGES_SQL);
  await q(TICKET_SEED_SQL);
  // O5 sequence seed, same unconditional pattern — but AFTER the
  // companies/contacts/deals seed: enrollments carry contact/deal FKs, so
  // on a fresh database this must run after SEED_SQL populates them (on
  // an upgraded database it is a no-op for existing ids).
  await q(SEQUENCE_SEED_SQL);
  // O7 marketing seed, same unconditional pattern — but AFTER the
  // companies/contacts/deals seed: submissions link contacts and a
  // deal, so on a fresh database those rows must exist first (on an
  // upgraded database it is a no-op for existing ids).
  await q(MARKETING_SEED_SQL);
  // Activities seed, same unconditional pattern — AFTER tickets/contacts
  // /deals: activities carry those FKs. On an upgraded database this is
  // a no-op for existing ids.
  await q(ACTIVITY_SEED_SQL);
  const counts = await qOne<Record<string, string>>(
    `SELECT (SELECT count(*)::text FROM companies) AS companies,
            (SELECT count(*)::text FROM contacts) AS contacts,
            (SELECT count(*)::text FROM tickets) AS tickets,
            (SELECT count(*)::text FROM boards) AS boards,
            (SELECT count(*)::text FROM board_items) AS board_items,
            (SELECT count(*)::text FROM sequences) AS sequences,
            (SELECT count(*)::text FROM sequence_enrollments) AS sequence_enrollments,
            (SELECT count(*)::text FROM campaigns) AS campaigns,
            (SELECT count(*)::text FROM intake_forms) AS intake_forms,
            (SELECT count(*)::text FROM form_submissions) AS form_submissions,
            (SELECT count(*)::text FROM activities) AS activities,
            (SELECT count(*)::text FROM sync_log) AS sync_log`
  );
  return NextResponse.json({ ok: true, alreadyInitialized, counts });
  } catch (e) {
    console.error('[demo-setup]', e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: 'setup failed' }, { status: 500 });
  }
}
