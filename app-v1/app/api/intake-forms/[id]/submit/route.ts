import { NextRequest, NextResponse } from 'next/server';
import { q, qOne, withTx } from '@/lib/db';
import { recordWebhook } from '@/lib/webhooks';
import {
  EMAIL_RE,
  getFormWithFields,
  isFieldVisible,
  normalizeEmail,
  TERMINAL_DEAL_STAGE_KEYS,
  UUID_RE,
} from '@/lib/marketing';

// Public-shape intake endpoint: the caller sends ONLY field answers
// keyed by field id — no internal contact/deal ids. It stays behind the
// demo passcode gate like every other demo API (middleware), so "public
// shape" describes the payload, not unauthenticated access. Nothing here
// sends, schedules, or triggers anything: a noted sequence is never
// executed, and no enrollment is created.
//
// Routing, in order:
// 1. Validate required + conditional-required fields (a field hidden by
//    its visibility rule is not required, and its answer is dropped).
// 2. Derive the contact from the answers: email from the lowest-order
//    email-type field, name from the lowest-order text-type field,
//    phone from the lowest-order phone-type field.
// 3. Deduplicate by (form_id, normalized email): a repeat submission
//    UPDATES the existing submission row and re-links the same contact
//    (filling only blank name/phone fields) instead of creating a
//    duplicate contact. A repeat never creates a second deal either —
//    it reuses the deal the first submission created.
// 4. A submission with no email links no contact and creates no deal;
//    its answers are still stored, so the campaign's submission count
//    stays honest.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'form id malformed' }, { status: 400 });
  }
  const { form, fields } = await getFormWithFields(id);
  if (!form) {
    return NextResponse.json({ ok: false, error: 'unknown form' }, { status: 404 });
  }
  const body = await req.json().catch(() => ({}));
  const rawValues = body.values;
  if (rawValues === null || typeof rawValues !== 'object' || Array.isArray(rawValues)) {
    return NextResponse.json({ ok: false, error: 'values must be an object keyed by field id' }, { status: 400 });
  }
  const byId = new Map(fields.map((f) => [f.id, f]));
  const raw: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawValues)) {
    if (!byId.has(key)) {
      return NextResponse.json({ ok: false, error: `unknown field id: ${key}` }, { status: 400 });
    }
    if (value === null || value === undefined) continue;
    if (typeof value !== 'string') {
      return NextResponse.json({ ok: false, error: `value for field ${key} must be a string` }, { status: 400 });
    }
    raw[key] = value;
  }
  // Visibility is evaluated against the RAW submitted values (see
  // lib/marketing.ts): a hidden field's answer is dropped below, and a
  // hidden required field is not required.
  const visible = new Map(fields.map((f) => [f.id, isFieldVisible(f, raw)]));
  const missing = fields.filter(
    (f) => f.required && visible.get(f.id) && (raw[f.id] === undefined || raw[f.id].trim() === '')
  );
  if (missing.length > 0) {
    return NextResponse.json(
      { ok: false, error: `missing required field(s): ${missing.map((f) => f.label).join(', ')}` },
      { status: 400 }
    );
  }
  const badEmail = fields.filter(
    (f) =>
      f.field_type === 'email' &&
      visible.get(f.id) &&
      raw[f.id] !== undefined &&
      raw[f.id].trim() !== '' &&
      !EMAIL_RE.test(raw[f.id].trim())
  );
  if (badEmail.length > 0) {
    return NextResponse.json(
      { ok: false, error: `invalid email in field(s): ${badEmail.map((f) => f.label).join(', ')}` },
      { status: 400 }
    );
  }
  const kept: Record<string, string> = {};
  for (const f of fields) {
    if (visible.get(f.id) && raw[f.id] !== undefined) kept[f.id] = raw[f.id];
  }
  const sorted = [...fields].sort((a, b) => a.sort_order - b.sort_order);
  const pick = (type: string): string | null => {
    const f = sorted.find((x) => x.field_type === type && visible.get(x.id) && kept[x.id] !== undefined);
    return f ? kept[f.id] : null;
  };
  const emailRaw = pick('email');
  const normalizedEmail = normalizeEmail(emailRaw);
  const contactName = pick('text');
  const contactPhone = pick('phone');

  const formRow = form as Record<string, unknown>;
  const campaignId = (formRow.campaign_id as string | null) ?? null;
  const campaign = campaignId
    ? await qOne<{ attribution_source_key: string | null }>(
        'SELECT attribution_source_key FROM campaigns WHERE id = $1',
        [campaignId]
      )
    : null;
  const sourceKey = campaign?.attribution_source_key ?? null;
  const createDeal = formRow.create_deal === true;
  // S-5 defense in depth: form creation now rejects terminal stages,
  // but a form created before that fix could still carry one — clamp
  // it to 'new' here so no submit ever routes a new deal to won/lost.
  const storedStageKey = (formRow.deal_stage_key as string | null) ?? 'new';
  const dealStageKey = TERMINAL_DEAL_STAGE_KEYS.includes(storedStageKey)
    ? 'new'
    : storedStageKey;

  // Pre-check for the dedup path (a concurrent second submit can still
  // hit the partial unique index; the 23505 catch below re-runs as an
  // update — same TOCTOU-documented pattern as the O2 deal guard).
  // S-2 honesty note: the 23505 retry covers form_submission ROWS
  // only. Contacts have NO unique constraint on lower(email) — only
  // the non-unique contacts_email_lower_idx — so two concurrent
  // first-submits can both miss the lookup below and insert two
  // contacts for one email. A unique contact constraint was NOT added:
  // O1 POST /api/contacts accepts duplicate emails freely with no
  // 23505 handling, so a constraint would turn those inserts into
  // unhandled 500s — an O1 behavior change out of scope for this fix.
  // The "no duplicate contact" claim therefore holds for the
  // single-threaded path only; do not state it unconditionally.
  const existing = normalizedEmail
    ? await qOne<{ id: string; contact_id: string | null; deal_id: string | null }>(
        'SELECT id, contact_id, deal_id FROM form_submissions WHERE form_id = $1 AND normalized_email = $2 LIMIT 1',
        [id, normalizedEmail]
      )
    : null;

  async function runAsUpdate(): Promise<Record<string, unknown>> {
    return withTx(async (txq) => {
      const sub = await txq<{ id: string; contact_id: string | null; deal_id: string | null }>(
        'SELECT id, contact_id, deal_id FROM form_submissions WHERE form_id = $1 AND normalized_email = $2 LIMIT 1',
        [id, normalizedEmail]
      );
      if (sub.length === 0) throw new Error('dedup row vanished');
      return finish(sub[0], true, txq);
    });
  }

  async function finish(
    prior: { id: string; contact_id: string | null; deal_id: string | null } | null,
    deduped: boolean,
    txq: <U = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<U[]>
  ): Promise<Record<string, unknown>> {
    // Contact: link by normalized email, fill only blank name/phone
    // (never overwrite a stored value with a form answer), and stamp
    // last-touch attribution from this form's campaign — but ONLY when
    // the form actually carries a campaign (S-1). A no-campaign
    // resubmit must not wipe a contact's existing attribution display
    // columns to NULL: the CASE below leaves them intact when $4 is
    // NULL, so the "via ..." line survives the resubmit.
    // Fix-round-2 typing note: the CASE guards must cast $4/$5
    // explicitly ($4::uuid, $5::text). An uncast $4 inside CASE WHEN
    // has no column to infer its type from, so pg rejects the whole
    // UPDATE with 42P08 "could not determine data type of parameter
    // $4" — which 500'd every existing-contact submit. The plain
    // assignment form ($4 in a SET column position) inferred fine;
    // CASE does not, hence the casts.
    let contact: Record<string, unknown> | null = null;
    if (normalizedEmail) {
      const found = await txq<{ id: string; display_name: string; email: string; phone: string | null; company_id: string | null }>(
        'SELECT id, display_name, email, phone, company_id FROM contacts WHERE lower(email) = $1 LIMIT 1',
        [normalizedEmail]
      );
      if (found.length > 0) {
        const c = found[0];
        const rows = await txq(
          `UPDATE contacts SET
             display_name = CASE WHEN (display_name IS NULL OR display_name = '') AND $2 <> '' THEN $2 ELSE display_name END,
             phone = CASE WHEN (phone IS NULL OR phone = '') AND $3 <> '' THEN $3 ELSE phone END,
             attribution_campaign_id = CASE WHEN $4::uuid IS NOT NULL THEN $4::uuid ELSE attribution_campaign_id END,
             attribution_source_key = CASE WHEN $4::uuid IS NOT NULL THEN $5::text ELSE attribution_source_key END
           WHERE id = $1
           RETURNING id, display_name, email, phone, company_id`,
          [c.id, contactName ?? '', contactPhone ?? '', campaignId, sourceKey]
        );
        contact = rows[0];
        if (contact) {
          await recordWebhook('contact.updated', 'contact', String(contact.id), {
            id: contact.id, display_name: contact.display_name, email: contact.email,
            phone: contact.phone, company_id: contact.company_id, source: 'intake_form',
          }, txq);
        }
      } else {
        const rows = await txq(
          `INSERT INTO contacts (display_name, email, phone, attribution_campaign_id, attribution_source_key)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id, display_name, email, phone, company_id`,
          [contactName ?? normalizedEmail, normalizedEmail, contactPhone, campaignId, sourceKey]
        );
        contact = rows[0];
        if (contact) {
          await recordWebhook('contact.created', 'contact', String(contact.id), {
            id: contact.id, display_name: contact.display_name, email: contact.email,
            phone: contact.phone, company_id: contact.company_id, source: 'intake_form',
          }, txq);
        }
      }
    }
    // Deal: reuse the first submission's deal on repeats; create only
    // when the form routes to deals AND a contact was linked.
    let deal: Record<string, unknown> | null = null;
    if (prior?.deal_id) {
      const rows = await txq(
        'SELECT id, name, stage_key, amount_cents FROM deals WHERE id = $1',
        [prior.deal_id]
      );
      deal = rows[0] ?? null;
    } else if (createDeal && contact) {
      const rows = await txq(
        `INSERT INTO deals (name, company_id, contact_id, stage_key, amount_cents, attribution_campaign_id, attribution_source_key)
         VALUES ($1, $2, $3, $4, NULL, $5, $6)
         RETURNING id, name, stage_key, amount_cents`,
        [
          `${String(formRow.name)} — ${String(contact.display_name)}`,
          contact.company_id,
          contact.id,
          dealStageKey,
          campaignId,
          sourceKey,
        ]
      );
      deal = rows[0];
    }
    // Submission: update the dedup row, or insert a fresh one.
    let submission: Record<string, unknown>;
    if (prior) {
      const rows = await txq(
        `UPDATE form_submissions SET contact_id = $2, deal_id = $3, submitted_at = now()
         WHERE id = $1 RETURNING id, form_id, normalized_email, contact_id, deal_id, submitted_at`,
        [prior.id, contact ? contact.id : null, deal ? deal.id : null]
      );
      submission = rows[0];
      await txq('DELETE FROM form_submission_values WHERE submission_id = $1', [prior.id]);
    } else {
      const rows = await txq(
        `INSERT INTO form_submissions (form_id, normalized_email, contact_id, deal_id)
         VALUES ($1, $2, $3, $4)
         RETURNING id, form_id, normalized_email, contact_id, deal_id, submitted_at`,
        [id, normalizedEmail, contact ? contact.id : null, deal ? deal.id : null]
      );
      submission = rows[0];
    }
    for (const f of fields) {
      if (kept[f.id] !== undefined) {
        await txq(
          `INSERT INTO form_submission_values (submission_id, field_id, value) VALUES ($1, $2, $3)`,
          [submission.id, f.id, kept[f.id]]
        );
      }
    }
    return {
      deduped,
      submission,
      contact: contact ? { id: contact.id, display_name: contact.display_name, email: contact.email } : null,
      deal: deal ? { id: deal.id, name: deal.name, stage_key: deal.stage_key } : null,
      values: Object.entries(kept).map(([field_id, value]) => ({ field_id, value })),
    };
  }

  try {
    const result = await withTx(async (txq) => finish(existing, existing !== null, txq));
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    // A concurrent submit won the (form_id, normalized_email) race:
    // re-run as an update against the row that now exists.
    if ((err as { code?: string }).code === '23505' && normalizedEmail) {
      const result = await runAsUpdate();
      return NextResponse.json({ ok: true, ...result });
    }
    throw err;
  }
}
