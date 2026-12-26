import { NextRequest, NextResponse } from 'next/server';
import { q, qOne, withTx } from '@/lib/db';
import { recordWebhook } from '@/lib/webhooks';
import { DEAL_SELECT, resolveRef } from '@/lib/deals';
import { buildDealStagePayload } from '@/lib/deal-webhook-payload';
import { UUID_RE } from '@/lib/crm';

type DealRow = { stage_key: string; lost_reason: string | null };

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A malformed id used to reach Postgres and 500 (invalid uuid syntax).
  if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: 'id malformed' }, { status: 400 });
  const existing = await qOne<DealRow>('SELECT stage_key, lost_reason FROM deals WHERE id = $1', [id]);
  if (!existing) return NextResponse.json({ ok: false, error: 'deal not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  // New stage, if given explicitly, must exist in deal_stages (data, not an enum).
  let stage_key = existing.stage_key;
  const stageGiven = body.stage_key !== undefined && body.stage_key !== null;
  if (stageGiven) {
    if (typeof body.stage_key !== 'string' || !body.stage_key) {
      return NextResponse.json({ ok: false, error: 'stage_key invalid' }, { status: 400 });
    }
    const stage = await qOne('SELECT key FROM deal_stages WHERE key = $1', [body.stage_key]);
    if (!stage) {
      return NextResponse.json({ ok: false, error: `unknown stage_key: ${body.stage_key}` }, { status: 400 });
    }
    stage_key = body.stage_key;
  }

  // Lost reason rules:
  // - Resulting stage not 'lost' => lost_reason is forced to NULL, whatever
  //   the request body carries (a stray reason must never survive on a
  //   won/qualified deal).
  // - Fresh move to 'lost' (was not lost) => a freshly supplied reason is
  //   required; a stale reason from the old row does NOT carry over.
  // - Already lost and staying lost => a supplied reason replaces, otherwise
  //   the existing reason is kept (name-only edits on a lost deal work).
  let lost_reason: string | null;
  if (stage_key !== 'lost') {
    lost_reason = null;
  } else if (existing.stage_key !== 'lost') {
    lost_reason =
      typeof body.lost_reason === 'string' && body.lost_reason.trim() ? body.lost_reason.trim() : null;
  } else if ('lost_reason' in body) {
    lost_reason =
      typeof body.lost_reason === 'string' && body.lost_reason.trim() ? body.lost_reason.trim() : null;
  } else {
    lost_reason = existing.lost_reason;
  }
  if (stage_key === 'lost' && !lost_reason) {
    return NextResponse.json({ ok: false, error: 'lost_reason required when stage is lost' }, { status: 400 });
  }

  const sets: string[] = ['stage_key = $1', 'lost_reason = $2'];
  const values: unknown[] = [stage_key, lost_reason];
  let n = 3;
  const add = (clause: string, value: unknown) => {
    sets.push(`${clause} = $${n}`);
    values.push(value);
    n += 1;
  };
  if (typeof body.name === 'string') {
    if (!body.name.trim()) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
    add('name', body.name.trim());
  }
  if (body.company_id !== undefined) {
    const company = await resolveRef('companies', body.company_id);
    if (!company.ok) return NextResponse.json({ ok: false, error: company.error }, { status: 400 });
    add('company_id', company.value);
  }
  if (body.contact_id !== undefined) {
    const contact = await resolveRef('contacts', body.contact_id);
    if (!contact.ok) return NextResponse.json({ ok: false, error: contact.error }, { status: 400 });
    add('contact_id', contact.value);
  }
  if (body.amount_cents !== undefined) {
    const amount =
      body.amount_cents === null || body.amount_cents === '' ? null : Number(body.amount_cents);
    if (amount !== null && (!Number.isFinite(amount) || amount < 0 || !Number.isInteger(amount))) {
      return NextResponse.json(
        { ok: false, error: 'amount_cents must be a non-negative integer' },
        { status: 400 }
      );
    }
    add('amount_cents', amount);
  }
  const stageChanged = stage_key !== existing.stage_key;
  const updated = await withTx(async (txq) => {
    await txq(`UPDATE deals SET ${sets.join(', ')} WHERE id = $${n}`, [...values, id]);
    const rows = await txq(`${DEAL_SELECT} WHERE d.id = $1`, [id]);
    const deal = rows[0] ?? null;
    if (stageChanged && deal) {
      const d = deal as {
        name?: string | null;
        amount_cents?: number | null;
        contact_id?: string | null;
        contact_name?: string | null;
        company_name?: string | null;
      };
      let phone: string | null = null;
      let email: string | null = null;
      const cid = d.contact_id ?? null;
      if (cid) {
        const rows = await txq<{ display_name: string | null; email: string | null; phone: string | null }>(
          'SELECT display_name, email, phone FROM contacts WHERE id = $1',
          [cid],
        );
        phone = rows[0]?.phone ?? null;
        email = rows[0]?.email ?? null;
      }
      await recordWebhook('deal.stage_changed', 'deal', id, buildDealStagePayload({
        id,
        from_stage: existing.stage_key as string,
        to_stage: stage_key as string,
        lost_reason: lost_reason ?? null,
        name: d.name ?? null,
        amount_cents: d.amount_cents ?? null,
        contact_id: cid,
        contact_name: d.contact_name ?? null,
        phone,
        email,
        company_name: d.company_name ?? null,
      }), txq);
    }
    return deal;
  });
  return NextResponse.json({ ok: true, deal: updated });
}
