import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { DEAL_SELECT, resolveRef } from '@/lib/deals';
import { parseAmountCents } from '@/lib/money.mjs';
import { asRecord } from '@/lib/request-body.mjs';
import { rejectNul } from '@/lib/text-field.mjs';

export async function GET() {
  const rows = await q(`${DEAL_SELECT} ORDER BY d.created_at ASC`);
  return NextResponse.json({ ok: true, deals: rows });
}

async function stageExists(key: string): Promise<boolean> {
  const row = await qOne('SELECT key FROM deal_stages WHERE key = $1', [key]);
  return row !== null;
}

export async function POST(req: NextRequest) {
  const body = asRecord(await req.json().catch(() => ({})));
  if (!body) return NextResponse.json({ ok: false, error: 'JSON object required' }, { status: 400 });
  const badText = rejectNul(body.name, 'name') || rejectNul(body.lost_reason, 'lost_reason')
    || rejectNul(body.external_system, 'external_system') || rejectNul(body.external_id, 'external_id');
  if (badText) return NextResponse.json({ ok: false, error: badText.error }, { status: 400 });
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
  const stage_key = typeof body.stage_key === 'string' && body.stage_key ? body.stage_key : 'new';
  if (!(await stageExists(stage_key))) {
    return NextResponse.json({ ok: false, error: `unknown stage_key: ${stage_key}` }, { status: 400 });
  }
  if (stage_key === 'lost') {
    const reason = typeof body.lost_reason === 'string' ? body.lost_reason.trim() : '';
    if (!reason) {
      return NextResponse.json({ ok: false, error: 'lost_reason required when stage is lost' }, { status: 400 });
    }
  }
  const amount = parseAmountCents(body.amount_cents);
  if (!amount.ok) return NextResponse.json({ ok: false, error: amount.error }, { status: 400 });
  const amount_cents = amount.value;
  const company = await resolveRef('companies', body.company_id);
  if (!company.ok) return NextResponse.json({ ok: false, error: company.error }, { status: 400 });
  const contact = await resolveRef('contacts', body.contact_id);
  if (!contact.ok) return NextResponse.json({ ok: false, error: contact.error }, { status: 400 });
  const external_system =
    typeof body.external_system === 'string' && body.external_system.trim()
      ? body.external_system.trim()
      : null;
  const external_id =
    typeof body.external_id === 'string' && body.external_id.trim()
      ? body.external_id.trim()
      : null;
  // Duplicate-deal guard: one deal per (external_system, external_id).
  // NULL external_id never collides (the partial unique index agrees).
  if (external_id !== null) {
    const dup = await qOne<{ id: string }>(
      `SELECT id FROM deals
       WHERE external_system IS NOT DISTINCT FROM $1 AND external_id = $2 LIMIT 1`,
      [external_system, external_id]
    );
    if (dup) {
      return NextResponse.json(
        { ok: false, error: 'deal with this external_system/external_id already exists', deal_id: dup.id },
        { status: 409 }
      );
    }
  }
  let rows;
  try {
    rows = await q(
      `INSERT INTO deals (name, company_id, contact_id, stage_key, amount_cents, lost_reason, external_system, external_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, name, company_id, contact_id, stage_key, amount_cents, lost_reason, external_system, external_id`,
      [
        name,
        company.value,
        contact.value,
        stage_key,
        amount_cents,
        stage_key === 'lost' ? String(body.lost_reason).trim() : null,
        external_system,
        external_id,
      ]
    );
  } catch (err) {
    // Race with the guard above: the partial unique index fires instead.
    if ((err as { code?: string }).code === '23505' && external_id !== null) {
      const dup = await qOne<{ id: string }>(
        `SELECT id FROM deals
         WHERE external_system IS NOT DISTINCT FROM $1 AND external_id = $2 LIMIT 1`,
        [external_system, external_id]
      );
      return NextResponse.json(
        { ok: false, error: 'deal with this external_system/external_id already exists', deal_id: dup?.id ?? null },
        { status: 409 }
      );
    }
    throw err;
  }
  const deal = rows[0];
  // Dead-map fallback, made live: a deal created with an external id gets
  // an external_id_map row so the sync receiver's map path can find it.
  // Requires an external_system (the map column is NOT NULL); a bare
  // external_id with no system is still guarded by the check above.
  if (external_system !== null && external_id !== null) {
    await q(
      `INSERT INTO external_id_map (office_kind, external_system, external_id, office_id)
       VALUES ('deal', $1, $2, $3)
       ON CONFLICT (office_kind, external_system, external_id) DO NOTHING`,
      [external_system, external_id, deal.id]
    );
  }
  return NextResponse.json({ ok: true, deal });
}
