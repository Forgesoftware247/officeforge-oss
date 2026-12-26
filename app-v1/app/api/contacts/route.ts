import { NextRequest, NextResponse } from 'next/server';
import { q, withTx } from '@/lib/db';
import { recordWebhook } from '@/lib/webhooks';
import { resolveRef } from '@/lib/deals';
import { CONTACT_SELECT, validateContactCreate } from '@/lib/crm';
import { asRecord } from '@/lib/request-body.mjs';

export async function GET() {
  const rows = await q(`${CONTACT_SELECT} ORDER BY c.created_at ASC`);
  return NextResponse.json({ ok: true, contacts: rows });
}

export async function POST(req: NextRequest) {
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const parsed = validateContactCreate(body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  const company = await resolveRef('companies', parsed.value.company_id);
  if (!company.ok) return NextResponse.json({ ok: false, error: company.error }, { status: 400 });
  const v = { ...parsed.value, company_id: company.value };
  const contact = await withTx(async (txq) => {
    const rows = await txq(
      'INSERT INTO contacts (company_id, display_name, email, phone) VALUES ($1, $2, $3, $4) RETURNING id',
      [v.company_id, v.display_name, v.email, v.phone],
    );
    const id = (rows[0] as { id: string }).id;
    await recordWebhook('contact.created', 'contact', id, {
      id,
      display_name: v.display_name,
      email: v.email,
      phone: v.phone,
      company_id: v.company_id,
    }, txq);
    const created = await txq(`${CONTACT_SELECT} WHERE c.id = $1`, [id]);
    return created[0];
  });
  return NextResponse.json({ ok: true, contact });
}
