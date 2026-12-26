import { NextRequest, NextResponse } from 'next/server';
import { q } from '@/lib/db';
import { getCampaignAttribution } from '@/lib/marketing';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Strict calendar-date validation: Date.parse rolls impossible dates
// forward (2026-02-30 -> 2026-03-02), and pg DATE then rejects the
// rolled value with an unhandled 500. Parse components and round-trip
// them through UTC, so only real calendar dates pass (M-1).
function parseDate(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !DATE_RE.test(raw)) {
    return { ok: false, error: 'date must be YYYY-MM-DD or null' };
  }
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return { ok: false, error: 'date must be a real calendar date (YYYY-MM-DD)' };
  }
  return { ok: true, value: raw };
}

export async function GET() {
  const rows = await q(
    `SELECT id, name, channel, status, start_date, end_date, budget_cents,
            attribution_source_key, created_at
     FROM campaigns ORDER BY created_at ASC`
  );
  const campaigns = [];
  for (const c of rows) {
    campaigns.push({ ...c, attribution: await getCampaignAttribution(String((c as Record<string, unknown>).id)) });
  }
  return NextResponse.json({ ok: true, campaigns });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
  // Channel and status are free TEXT by design (SOW v2: generic where
  // free) — no enum validation, so other verticals are never blocked.
  const channel =
    typeof body.channel === 'string' && body.channel.trim() ? body.channel.trim() : null;
  const status =
    typeof body.status === 'string' && body.status.trim() ? body.status.trim() : 'active';
  const start = parseDate(body.start_date);
  if (!start.ok) return NextResponse.json({ ok: false, error: `start_date: ${start.error}` }, { status: 400 });
  const end = parseDate(body.end_date);
  if (!end.ok) return NextResponse.json({ ok: false, error: `end_date: ${end.error}` }, { status: 400 });
  if (start.value && end.value && end.value < start.value) {
    return NextResponse.json({ ok: false, error: 'end_date must not be before start_date' }, { status: 400 });
  }
  // Number() coercion (string "5000" accepted, boolean coerced) is the
  // DELIBERATE convention shared with O2 deals POST — kept for
  // consistency across *_cents fields, not an oversight (S-4).
  const budget_cents =
    body.budget_cents === null || body.budget_cents === undefined || body.budget_cents === ''
      ? null
      : Number(body.budget_cents);
  if (
    budget_cents !== null &&
    (!Number.isFinite(budget_cents) ||
      budget_cents < 0 ||
      !Number.isInteger(budget_cents) ||
      // M-1: a finite integer can still exceed BIGINT. JS cannot
      // represent integers above MAX_SAFE_INTEGER exactly, so that is
      // the safe bound — anything larger is a 400, never a pg 500.
      budget_cents > Number.MAX_SAFE_INTEGER)
  ) {
    return NextResponse.json(
      { ok: false, error: 'budget_cents must be a non-negative safe integer' },
      { status: 400 }
    );
  }
  const attribution_source_key =
    typeof body.attribution_source_key === 'string' && body.attribution_source_key.trim()
      ? body.attribution_source_key.trim()
      : null;
  const rows = await q(
    `INSERT INTO campaigns (name, channel, status, start_date, end_date, budget_cents, attribution_source_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, name, channel, status, start_date, end_date, budget_cents, attribution_source_key, created_at`,
    [name, channel, status, start.value, end.value, budget_cents, attribution_source_key]
  );
  const campaign = rows[0];
  return NextResponse.json({
    ok: true,
    campaign: { ...campaign, attribution: await getCampaignAttribution(String(campaign.id)) },
  });
}
