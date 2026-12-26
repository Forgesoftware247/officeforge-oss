import { NextRequest, NextResponse } from 'next/server';
import { qOne } from '@/lib/db';
import { getCampaignAttribution, UUID_RE } from '@/lib/marketing';

// Attribution is computed at request time from form_submissions (see
// lib/marketing.ts) — never stored, so it always matches the submissions.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'campaign id malformed' }, { status: 400 });
  }
  const campaign = await qOne(
    `SELECT id, name, channel, status, attribution_source_key
     FROM campaigns WHERE id = $1`,
    [id]
  );
  if (!campaign) {
    return NextResponse.json({ ok: false, error: 'unknown campaign' }, { status: 404 });
  }
  return NextResponse.json({
    ok: true,
    campaign,
    attribution: await getCampaignAttribution(id),
  });
}
