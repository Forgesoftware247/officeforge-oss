import { NextResponse } from 'next/server';
import { q } from '@/lib/db';

export async function GET() {
  const rows = await q(
    'SELECT key, label, probability, sort_order FROM deal_stages ORDER BY sort_order ASC'
  );
  return NextResponse.json({ ok: true, stages: rows });
}
