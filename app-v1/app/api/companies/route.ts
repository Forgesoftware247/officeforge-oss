import { NextRequest, NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { COMPANY_SELECT, validateCompanyCreate } from '@/lib/crm';
import { asRecord } from '@/lib/request-body.mjs';

export async function GET() {
  const rows = await q(`${COMPANY_SELECT} ORDER BY created_at ASC`);
  return NextResponse.json({ ok: true, companies: rows });
}

export async function POST(req: NextRequest) {
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const parsed = validateCompanyCreate(body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const v = parsed.value;
  const rows = await q(
    'INSERT INTO companies (name, phone, website) VALUES ($1, $2, $3) RETURNING id, name, phone, website, created_at',
    [v.name, v.phone, v.website],
  );
  return NextResponse.json({ ok: true, company: rows[0] });
}
