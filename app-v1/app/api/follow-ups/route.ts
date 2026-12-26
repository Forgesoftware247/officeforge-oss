import { NextRequest, NextResponse } from 'next/server';
import { followUpsEnabled, loadFollowUps } from '@/lib/follow-ups-db';
import { parseStaleDays } from '@/lib/follow-ups.mjs';

// GET /api/follow-ups?stale_days=14 — open tasks bucketed (overdue, today,
// this week, later, no date) in office time, plus open deals gone quiet.
// Read-only; sends nothing. 404 while FF_FOLLOW_UPS is off.
export async function GET(req: NextRequest) {
  if (!followUpsEnabled()) {
    return NextResponse.json({ ok: false, error: 'follow_ups_disabled' }, { status: 404 });
  }
  const staleDays = parseStaleDays(new URL(req.url).searchParams.get('stale_days'));
  return NextResponse.json({ ok: true, ...(await loadFollowUps(new Date(), staleDays)) });
}
