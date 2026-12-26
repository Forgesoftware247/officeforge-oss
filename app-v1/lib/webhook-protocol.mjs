// Oak Office ↔ Field Oak webhook contract v1.
// Pure Node (no DB, no network). Oak Office delivery and the Field Oak
// receiver must stay in lockstep on these headers and the signed string.
//
// Canonical string: `${timestamp}.${delivery_id}.${rawBody}`
// Signature header:  x-officeforge-signature: v1=<hex hmac-sha256>
// Timestamp header:  x-officeforge-timestamp: unix seconds
// Delivery id:       x-officeforge-delivery-id: outbox row uuid
// Event header:      x-officeforge-event: contact.created | ...
//
// Delivery is ON only when ALL of these env vars are set:
//   OFFICE_WEBHOOK_DELIVERY=true|1
//   OFFICE_WEBHOOK_OUTBOUND_URL=https://...
//   OFFICE_WEBHOOK_SIGNING_SECRET=<secret>
// The flag is off by default. This module never reads process.env itself
// for delivery; callers pass an env object. Nothing here sends email or SMS.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-officeforge-signature';
export const TIMESTAMP_HEADER = 'x-officeforge-timestamp';
export const DELIVERY_ID_HEADER = 'x-officeforge-delivery-id';
export const EVENT_HEADER = 'x-officeforge-event';

export const MAX_ATTEMPTS = 5;
export const BACKOFF_CAP_MINUTES = 60;
export const MAX_SKEW_MS = 5 * 60 * 1000;

export function webhookDeliveryReady(env = {}) {
  const flag = String(env.OFFICE_WEBHOOK_DELIVERY ?? '').trim().toLowerCase();
  const enabled = flag === '1' || flag === 'true' || flag === 'yes';
  const url = typeof env.OFFICE_WEBHOOK_OUTBOUND_URL === 'string'
    ? env.OFFICE_WEBHOOK_OUTBOUND_URL.trim()
    : '';
  const secret = typeof env.OFFICE_WEBHOOK_SIGNING_SECRET === 'string'
    ? env.OFFICE_WEBHOOK_SIGNING_SECRET.trim()
    : '';
  if (!enabled) return { ok: false, reason: 'delivery_disabled' };
  if (!url) return { ok: false, reason: 'outbound_url_missing' };
  if (!/^https?:\/\//i.test(url)) return { ok: false, reason: 'outbound_url_invalid' };
  if (!secret) return { ok: false, reason: 'signing_secret_missing' };
  return { ok: true, url, secret };
}

export function signingPayload(timestamp, deliveryId, rawBody) {
  return `${timestamp}.${deliveryId}.${rawBody}`;
}

export function signWebhook(secret, timestamp, deliveryId, rawBody) {
  const hex = createHmac('sha256', secret)
    .update(signingPayload(String(timestamp), String(deliveryId), rawBody))
    .digest('hex');
  return `v1=${hex}`;
}

export function buildRawBody(row) {
  return JSON.stringify({
    event: row.event,
    entity_kind: row.entity_kind,
    entity_id: row.entity_id ?? null,
    payload: row.payload ?? {},
    delivery_id: row.id,
  });
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyWebhookSignature({
  secret,
  signature,
  timestamp,
  deliveryId,
  rawBody,
  nowMs = Date.now(),
  maxSkewMs = MAX_SKEW_MS,
}) {
  if (!secret) return { ok: false, error: 'secret_missing' };
  if (!signature || !timestamp || !deliveryId) {
    return { ok: false, error: 'missing_headers' };
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, error: 'timestamp_invalid' };
  const tsMs = ts < 1e12 ? ts * 1000 : ts;
  if (Math.abs(nowMs - tsMs) > maxSkewMs) return { ok: false, error: 'timestamp_skew' };
  const want = signWebhook(secret, String(timestamp), String(deliveryId), rawBody);
  const got = String(signature).trim();
  if (!safeEqualHex(want, got)) return { ok: false, error: 'bad_signature' };
  return { ok: true };
}

export function backoffMs(attemptCount) {
  const minutes = Math.min(2 ** attemptCount, BACKOFF_CAP_MINUTES);
  return minutes * 60 * 1000;
}

export function isEligible(row, now) {
  if (!row) return false;
  if (row.status === 'delivered' || row.status === 'dead') return false;
  const attempts = Number(row.attempt_count ?? 0);
  if (attempts >= MAX_ATTEMPTS) return false;
  if (row.next_retry_at) {
    const at = new Date(row.next_retry_at).getTime();
    if (Number.isFinite(at) && at > now.getTime()) return false;
  }
  return row.status === 'recorded' || row.status === 'failed';
}

// Drain eligible outbox rows through an injected poster. Never posts when
// the flag is off. One attempt per eligible row per call. Idempotent:
// delivered/dead rows are skipped; retries reuse the same delivery id
// (the outbox row id).
export async function deliverOutboxRows(rows, deps) {
  const ready = webhookDeliveryReady(deps.env ?? {});
  const now = deps.now instanceof Date ? deps.now : new Date();
  const post = deps.post;
  const results = {
    delivered: 0,
    failed: 0,
    dead: 0,
    skipped: 0,
    reason: ready.ok ? undefined : ready.reason,
    attempts: [],
  };
  if (!ready.ok) {
    results.skipped = Array.isArray(rows) ? rows.length : 0;
    return results;
  }
  for (const row of rows) {
    if (!isEligible(row, now)) {
      results.skipped += 1;
      continue;
    }
    const rawBody = buildRawBody(row);
    const timestamp = String(Math.floor(now.getTime() / 1000));
    const headers = {
      'content-type': 'application/json',
      [SIGNATURE_HEADER]: signWebhook(ready.secret, timestamp, row.id, rawBody),
      [TIMESTAMP_HEADER]: timestamp,
      [DELIVERY_ID_HEADER]: String(row.id),
      [EVENT_HEADER]: String(row.event),
    };
    let status = 0;
    let error = '';
    try {
      const res = await post(ready.url, { headers, body: rawBody });
      status = Number(res && res.status) || 0;
      if (status >= 200 && status < 300) {
        results.delivered += 1;
        results.attempts.push({ id: row.id, status: 'delivered', http_status: status });
        if (deps.onSuccess) await deps.onSuccess(row, now);
        continue;
      }
      error = `http_${status || 'error'}`;
    } catch (err) {
      error = err && err.message ? String(err.message) : 'post_failed';
    }
    const nextAttempts = Number(row.attempt_count ?? 0) + 1;
    const dead = nextAttempts >= MAX_ATTEMPTS;
    const nextRetryAt = dead ? null : new Date(now.getTime() + backoffMs(nextAttempts));
    if (dead) results.dead += 1;
    else results.failed += 1;
    results.attempts.push({
      id: row.id,
      status: dead ? 'dead' : 'failed',
      http_status: status || null,
      error,
      attempt_count: nextAttempts,
      next_retry_at: nextRetryAt ? nextRetryAt.toISOString() : null,
    });
    if (deps.onFailure) await deps.onFailure(row, { error, nextAttempts, dead, nextRetryAt, now });
  }
  return results;
}
