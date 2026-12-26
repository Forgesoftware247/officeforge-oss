import { NextRequest, NextResponse } from 'next/server';
import { q, qOne } from '@/lib/db';
import { campaignExists, sequenceExists, stageExists, TERMINAL_DEAL_STAGE_KEYS, UUID_RE } from '@/lib/marketing';

export async function GET(req: NextRequest) {
  const campaign_id = req.nextUrl.searchParams.get('campaign_id');
  if (campaign_id !== null && campaign_id !== '' && !UUID_RE.test(campaign_id)) {
    return NextResponse.json({ ok: false, error: 'campaign_id malformed' }, { status: 400 });
  }
  const rows = await q(
    `SELECT f.id, f.campaign_id, f.name, f.description, f.create_deal,
            f.deal_stage_key, f.note_sequence_id, f.created_at,
            c.name AS campaign_name,
            (SELECT count(*)::int FROM intake_form_fields ff WHERE ff.form_id = f.id) AS field_count,
            (SELECT count(*)::int FROM form_submissions s WHERE s.form_id = f.id) AS submission_count
     FROM intake_forms f LEFT JOIN campaigns c ON c.id = f.campaign_id
     ${campaign_id ? 'WHERE f.campaign_id = $1' : ''}
     ORDER BY f.created_at ASC`,
    campaign_id ? [campaign_id] : []
  );
  return NextResponse.json({ ok: true, forms: rows });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return NextResponse.json({ ok: false, error: 'name required' }, { status: 400 });
  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim()
      : null;
  // Campaign is OPTIONAL: a form may stand alone and gain a campaign
  // later (campaign_id is SET NULL on campaign delete, never cascade).
  let campaign_id: string | null = null;
  if (body.campaign_id !== undefined && body.campaign_id !== null && body.campaign_id !== '') {
    if (typeof body.campaign_id !== 'string' || !UUID_RE.test(body.campaign_id)) {
      return NextResponse.json({ ok: false, error: 'campaign_id malformed' }, { status: 400 });
    }
    if (!(await campaignExists(body.campaign_id))) {
      return NextResponse.json({ ok: false, error: `unknown campaign_id: ${body.campaign_id}` }, { status: 400 });
    }
    campaign_id = body.campaign_id;
  }
  const create_deal = body.create_deal === true;
  // Routing rule, stage reuses deal_stages (never a second pipeline):
  // a deal stage is required only when the form creates deals, and it
  // defaults to 'new'. When create_deal is false the stage is NULL.
  let deal_stage_key: string | null = null;
  if (create_deal) {
    const stage =
      typeof body.deal_stage_key === 'string' && body.deal_stage_key ? body.deal_stage_key : 'new';
    if (!(await stageExists(stage))) {
      return NextResponse.json({ ok: false, error: `unknown deal_stage_key: ${stage}` }, { status: 400 });
    }
    // S-5: intake must not route new deals directly to a terminal
    // stage — a form-created deal starts open and reaches won/lost
    // only by later movement (a won-routed deal would otherwise count
    // toward won value immediately).
    if (TERMINAL_DEAL_STAGE_KEYS.includes(stage)) {
      return NextResponse.json(
        { ok: false, error: `deal_stage_key must not be a terminal stage (${stage}): intake deals start in an open stage` },
        { status: 400 }
      );
    }
    deal_stage_key = stage;
  }
  // Noted sequence only: recorded on the form, NEVER executed by any
  // intake path (SOW v2 one-automation-path rule — O5 owns execution).
  let note_sequence_id: string | null = null;
  if (body.note_sequence_id !== undefined && body.note_sequence_id !== null && body.note_sequence_id !== '') {
    if (typeof body.note_sequence_id !== 'string' || !UUID_RE.test(body.note_sequence_id)) {
      return NextResponse.json({ ok: false, error: 'note_sequence_id malformed' }, { status: 400 });
    }
    if (!(await sequenceExists(body.note_sequence_id))) {
      return NextResponse.json({ ok: false, error: `unknown note_sequence_id: ${body.note_sequence_id}` }, { status: 400 });
    }
    note_sequence_id = body.note_sequence_id;
  }
  const rows = await q(
    `INSERT INTO intake_forms (campaign_id, name, description, create_deal, deal_stage_key, note_sequence_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, campaign_id, name, description, create_deal, deal_stage_key, note_sequence_id, created_at`,
    [campaign_id, name, description, create_deal, deal_stage_key, note_sequence_id]
  );
  return NextResponse.json({ ok: true, form: rows[0] });
}
