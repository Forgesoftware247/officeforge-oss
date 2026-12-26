import { NextRequest, NextResponse } from 'next/server';
import { searchAll } from '@/lib/search';

export const dynamic = 'force-dynamic';

// GET /api/search?q=... — read-only, behind the passcode gate like every /api route.
export async function GET(req: NextRequest) {
  const results = await searchAll(req.nextUrl.searchParams.get('q') ?? '');
  return NextResponse.json({ ok: true, ...results }, { headers: { 'cache-control': 'no-store' } });
}
