import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import {
  COMPANY_SELECT,
  UUID_RE,
  getCompanyRecord,
  validateCompanyPatch,
  type CompanyFields,
} from '@/lib/crm';
import { COMPANY_PATCH_COLUMNS, presentColumns } from '@/lib/patch-columns.mjs';
import { asRecord } from '@/lib/request-body.mjs';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const record = await getCompanyRecord(id);
  if (!record) return NextResponse.json({ ok: false, error: 'company not found' }, { status: 404 });
  return NextResponse.json({ ok: true, ...record });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const existing = await qOne<CompanyFields>(
    'SELECT name, phone, website FROM companies WHERE id = $1',
    [id],
  );
  if (!existing) return NextResponse.json({ ok: false, error: 'company not found' }, { status: 404 });
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const parsed = validateCompanyPatch(existing, body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const v = parsed.value;
  const cols = presentColumns(body, COMPANY_PATCH_COLUMNS);
  if (cols.length === 0) {
    const company = await qOne(`${COMPANY_SELECT} WHERE id = $1`, [id]);
    return NextResponse.json({ ok: true, company });
  }
  const sets = cols.map((col, i) => `${col} = $${i + 1}`);
  const values = cols.map((col) => v[col as keyof CompanyFields]);
  await q(`UPDATE companies SET ${sets.join(', ')} WHERE id = $${cols.length + 1}`, [...values, id]);
  const company = await qOne(`${COMPANY_SELECT} WHERE id = $1`, [id]);
  return NextResponse.json({ ok: true, company });
}
