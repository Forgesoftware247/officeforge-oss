import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  webhookDeliveryReady,
  signWebhook,
  verifyWebhookSignature,
  buildRawBody,
  backoffMs,
  isEligible,
  deliverOutboxRows,
  MAX_ATTEMPTS,
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  DELIVERY_ID_HEADER,
  EVENT_HEADER,
} from '../lib/webhook-protocol.mjs';

const SECRET = 'test-signing-secret-not-for-production';
const NOW = new Date('2026-11-15T23:45:00Z');
const ROW = {
  id: '19191919-0000-4000-8000-000000000001',
  event: 'contact.created',
  entity_kind: 'contact',
  entity_id: 'bbbbbbbb-0000-4000-8000-000000000001',
  payload: { id: 'bbbbbbbb-0000-4000-8000-000000000001', display_name: 'Test Office One' },
  status: 'recorded',
  attempt_count: 0,
  next_retry_at: null,
};

function enabledEnv(url) {
  return {
    OFFICE_WEBHOOK_DELIVERY: 'true',
    OFFICE_WEBHOOK_OUTBOUND_URL: url,
    OFFICE_WEBHOOK_SIGNING_SECRET: SECRET,
  };
}

function startMock(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${port}/hooks`,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

describe('webhook delivery flag', () => {
  it('is off by default and when any required value is missing', () => {
    assert.equal(webhookDeliveryReady({}).ok, false);
    assert.equal(webhookDeliveryReady({}).reason, 'delivery_disabled');
    assert.equal(
      webhookDeliveryReady({ OFFICE_WEBHOOK_OUTBOUND_URL: 'https://example.invalid/hooks' }).reason,
      'delivery_disabled',
    );
    assert.equal(
      webhookDeliveryReady({
        OFFICE_WEBHOOK_DELIVERY: 'true',
        OFFICE_WEBHOOK_OUTBOUND_URL: 'https://example.invalid/hooks',
      }).reason,
      'signing_secret_missing',
    );
    assert.equal(
      webhookDeliveryReady({
        OFFICE_WEBHOOK_DELIVERY: 'true',
        OFFICE_WEBHOOK_SIGNING_SECRET: SECRET,
      }).reason,
      'outbound_url_missing',
    );
    assert.equal(
      webhookDeliveryReady({
        OFFICE_WEBHOOK_DELIVERY: 'true',
        OFFICE_WEBHOOK_OUTBOUND_URL: 'ftp://example.invalid/hooks',
        OFFICE_WEBHOOK_SIGNING_SECRET: SECRET,
      }).reason,
      'outbound_url_invalid',
    );
  });
  it('is ready only when the flag, http(s) URL, and secret are all set', () => {
    const r = webhookDeliveryReady(enabledEnv('https://example.invalid/hooks'));
    assert.equal(r.ok, true);
    assert.equal(r.url, 'https://example.invalid/hooks');
  });
});

describe('HMAC signature contract', () => {
  it('round-trips a valid signature and rejects a tampered body or secret', () => {
    const raw = buildRawBody(ROW);
    const ts = '1731714300';
    const sig = signWebhook(SECRET, ts, ROW.id, raw);
    assert.match(sig, /^v1=[0-9a-f]{64}$/);
    const nowMs = Number(ts) * 1000;
    assert.equal(verifyWebhookSignature({
      secret: SECRET, signature: sig, timestamp: ts, deliveryId: ROW.id, rawBody: raw, nowMs,
    }).ok, true);
    assert.equal(verifyWebhookSignature({
      secret: SECRET, signature: sig, timestamp: ts, deliveryId: ROW.id, rawBody: raw + 'x', nowMs,
    }).error, 'bad_signature');
    assert.equal(verifyWebhookSignature({
      secret: 'wrong', signature: sig, timestamp: ts, deliveryId: ROW.id, rawBody: raw, nowMs,
    }).error, 'bad_signature');
  });
  it('rejects a stale timestamp and missing headers', () => {
    const raw = buildRawBody(ROW);
    const ts = '1731714300';
    const sig = signWebhook(SECRET, ts, ROW.id, raw);
    assert.equal(verifyWebhookSignature({
      secret: SECRET, signature: sig, timestamp: ts, deliveryId: ROW.id, rawBody: raw,
      nowMs: Number(ts) * 1000 + 6 * 60 * 1000,
    }).error, 'timestamp_skew');
    assert.equal(verifyWebhookSignature({
      secret: SECRET, signature: sig, timestamp: ts, deliveryId: null, rawBody: raw,
      nowMs: Number(ts) * 1000,
    }).error, 'missing_headers');
  });
});

describe('eligibility and backoff', () => {
  it('skips delivered and dead rows, and rows waiting on backoff', () => {
    assert.equal(isEligible({ ...ROW }, NOW), true);
    assert.equal(isEligible({ ...ROW, status: 'delivered' }, NOW), false);
    assert.equal(isEligible({ ...ROW, status: 'dead' }, NOW), false);
    assert.equal(isEligible({ ...ROW, status: 'failed', attempt_count: MAX_ATTEMPTS }, NOW), false);
    assert.equal(isEligible({
      ...ROW, status: 'failed', attempt_count: 1, next_retry_at: '2026-11-15T23:50:00Z',
    }, NOW), false);
    assert.equal(isEligible({
      ...ROW, status: 'failed', attempt_count: 1, next_retry_at: '2026-11-15T23:40:00Z',
    }, NOW), true);
  });
  it('caps exponential backoff at 60 minutes', () => {
    assert.equal(backoffMs(1), 2 * 60 * 1000);
    assert.equal(backoffMs(2), 4 * 60 * 1000);
    assert.equal(backoffMs(10), 60 * 60 * 1000);
  });
});

describe('delivery against a local mock receiver', () => {
  it('posts nothing when the flag is off', async () => {
    let calls = 0;
    const result = await deliverOutboxRows([ROW], {
      env: {},
      now: NOW,
      post: async () => { calls += 1; return { status: 200 }; },
    });
    assert.equal(result.reason, 'delivery_disabled');
    assert.equal(result.delivered, 0);
    assert.equal(result.skipped, 1);
    assert.equal(calls, 0);
  });

  it('signs the body, delivers once, and skips an already-delivered retry', async () => {
    const received = [];
    const mock = await startMock((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        received.push({
          path: req.url,
          headers: req.headers,
          raw,
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    const outcomes = [];
    try {
      const first = await deliverOutboxRows([ROW], {
        env: enabledEnv(mock.url),
        now: NOW,
        post: (url, init) => fetch(url, { method: 'POST', headers: init.headers, body: init.body })
          .then((r) => ({ status: r.status })),
        onSuccess: (row) => { outcomes.push(`ok:${row.id}`); },
      });
      assert.equal(first.delivered, 1);
      assert.equal(first.failed, 0);
      assert.equal(received.length, 1);
      const hit = received[0];
      assert.equal(hit.path, '/hooks');
      const ts = hit.headers[TIMESTAMP_HEADER];
      const sig = hit.headers[SIGNATURE_HEADER];
      const deliveryId = hit.headers[DELIVERY_ID_HEADER];
      assert.equal(deliveryId, ROW.id);
      assert.equal(hit.headers[EVENT_HEADER], 'contact.created');
      const verified = verifyWebhookSignature({
        secret: SECRET, signature: sig, timestamp: ts, deliveryId, rawBody: hit.raw,
        nowMs: NOW.getTime(),
      });
      assert.equal(verified.ok, true);
      assert.deepEqual(JSON.parse(hit.raw).payload, ROW.payload);

      const already = { ...ROW, status: 'delivered', attempt_count: 1 };
      const second = await deliverOutboxRows([already], {
        env: enabledEnv(mock.url),
        now: NOW,
        post: (url, init) => fetch(url, { method: 'POST', headers: init.headers, body: init.body })
          .then((r) => ({ status: r.status })),
      });
      assert.equal(second.skipped, 1);
      assert.equal(second.delivered, 0);
      assert.equal(received.length, 1);
      assert.deepEqual(outcomes, [`ok:${ROW.id}`]);
    } finally {
      await mock.close();
    }
  });

  it('retries a failed post with the same delivery id, then dead-letters after 5 attempts', async () => {
    const ids = [];
    const mock = await startMock((req, res) => {
      ids.push(req.headers[DELIVERY_ID_HEADER]);
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: false }));
    });
    try {
      const failures = [];
      let row = { ...ROW };
      for (let i = 1; i <= MAX_ATTEMPTS; i += 1) {
        const result = await deliverOutboxRows([row], {
          env: enabledEnv(mock.url),
          now: NOW,
          post: (url, init) => fetch(url, { method: 'POST', headers: init.headers, body: init.body })
            .then((r) => ({ status: r.status })),
          onFailure: (r, info) => { failures.push(info); },
        });
        if (i < MAX_ATTEMPTS) {
          assert.equal(result.failed, 1);
          assert.equal(result.dead, 0);
          assert.equal(failures[i - 1].dead, false);
          assert.equal(failures[i - 1].nextAttempts, i);
          row = {
            ...row,
            status: 'failed',
            attempt_count: i,
            next_retry_at: null, // force: tests advance past backoff by clearing it
          };
        } else {
          assert.equal(result.dead, 1);
          assert.equal(result.failed, 0);
          assert.equal(failures[i - 1].dead, true);
        }
      }
      assert.equal(ids.length, MAX_ATTEMPTS);
      assert.ok(ids.every((id) => id === ROW.id));
      const afterDead = await deliverOutboxRows([{ ...row, status: 'dead', attempt_count: MAX_ATTEMPTS }], {
        env: enabledEnv(mock.url),
        now: NOW,
        post: async () => { throw new Error('should not post a dead row'); },
      });
      assert.equal(afterDead.skipped, 1);
      assert.equal(afterDead.delivered, 0);
    } finally {
      await mock.close();
    }
  });
});
