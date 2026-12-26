import { NextRequest, NextResponse } from 'next/server';
import { qOne, withTx } from '@/lib/db';
import { recordWebhook } from '@/lib/webhooks';
import { resolveRef } from '@/lib/deals';
import {
  CONTACT_SELECT,
  UUID_RE,
  getContactRecord,
  validateContactPatch,
  type ContactFields,
} from '@/lib/crm';
import { CONTACT_PATCH_COLUMNS, presentColumns } from '@/lib/patch-columns.mjs';
import { asRecord } from '@/lib/request-body.mjs';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const record = await getContactRecord(id);
  if (!record) return NextResponse.json({ ok: false, error: 'contact not found' }, { status: 404 });
  return NextResponse.json({ ok: true, ...record });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const existing = await qOne<ContactFields>(
    'SELECT display_name, email, phone, company_id FROM contacts WHERE id = $1',
    [id],
  );
  if (!existing) return NextResponse.json({ ok: false, error: 'contact not found' }, { status: 404 });
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const parsed = validateContactPatch(existing, body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  if ('company_id' in (body as object)) {
    const company = await resolveRef('companies', parsed.value.company_id);
    if (!company.ok) return NextResponse.json({ ok: false, error: company.error }, { status: 400 });
  }
  const v = parsed.value;
  // Only columns the request actually sent. Writing the whole row from the
  // earlier SELECT put a concurrent edit of another field back.
  const cols = presentColumns(body, CONTACT_PATCH_COLUMNS);
  if (cols.length === 0) {
    const row = await qOne(`${CONTACT_SELECT} WHERE c.id = $1`, [id]);
    return NextResponse.json({ ok: true, contact: row });
  }
  const sets = cols.map((col, i) => `${col} = $${i + 1}`);
  const values = cols.map((col) => v[col as keyof ContactFields]);
  const contact = await withTx(async (txq) => {
    await txq(`UPDATE contacts SET ${sets.join(', ')} WHERE id = $${cols.length + 1}`, [...values, id]);
    const rows = await txq(`${CONTACT_SELECT} WHERE c.id = $1`, [id]);
    const row = rows[0] as ContactFields & { display_name: string; email: string | null; phone: string | null; company_id: string | null } | undefined;
    if (row) {
      await recordWebhook('contact.updated', 'contact', id, {
        id,
        display_name: row.display_name,
        email: row.email,
        phone: row.phone,
        company_id: row.company_id,
      }, txq);
    }
    return row ?? null;
  });
  return NextResponse.json({ ok: true, contact });
}
