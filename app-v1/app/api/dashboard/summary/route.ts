import { NextResponse } from 'next/server';
import { getDashboardSummary } from '@/lib/dashboard';

// O6 dashboards: read-only aggregates, computed at request time from
// existing rows (lib/dashboard.ts). Nothing here writes, stores, sends,
// or schedules anything.
export async function GET() {
  const summary = await getDashboardSummary();
  return NextResponse.json({ ok: true, summary });
}
