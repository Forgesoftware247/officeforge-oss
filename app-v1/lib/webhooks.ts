// Outbound webhook emitters for the Field Oak contract.
// Events are always written to webhook_outbox (status 'recorded').
// Delivery is OFF by default and stays off unless the explicit delivery
// flag, outbound URL, and signing secret are all set (see
// lib/webhook-protocol.mjs). Even then, nothing is posted until someone
// calls POST /api/webhooks/deliver — recordWebhook never delivers.
// This module does not send email or SMS.
import { q } from './db';
import {
  deliverOutboxRows,
  webhookDeliveryReady,
} from './webhook-protocol.mjs';

export { webhookDeliveryReady };

export type WebhookEvent =
  | 'ticket.created'
  | 'contact.created'
  | 'contact.updated'
  | 'deal.stage_changed';

export type TxQuery = <U = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<U[]>;

// URL-configured only. Not sufficient to start delivery on its own —
// use webhookDeliveryReady for the actual gate.
export function outboundWebhooksEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.OFFICE_WEBHOOK_OUTBOUND_URL && env.OFFICE_WEBHOOK_OUTBOUND_URL.trim());
}

export function webhookPayload(event: WebhookEvent, entity: Record<string, unknown>): {
  event: WebhookEvent;
  entity: Record<string, unknown>;
} {
  return { event, entity };
}

export async function recordWebhook(
  event: WebhookEvent,
  entityKind: string,
  entityId: string,
  payload: Record<string, unknown>,
  txq: TxQuery = q
): Promise<void> {
  await txq(
    `INSERT INTO webhook_outbox (event, entity_kind, entity_id, payload)
     VALUES ($1, $2, $3, $4::jsonb)`,
    [event, entityKind, entityId, JSON.stringify(payload)]
  );
}

export type OutboxRow = {
  id: string;
  event: string;
  entity_kind: string;
  entity_id: string | null;
  payload: Record<string, unknown> | null;
  status: string;
  attempt_count: number;
  next_retry_at: string | Date | null;
  last_error?: string | null;
};

async function defaultPost(url: string, init: { headers: Record<string, string>; body: string }): Promise<{ status: number }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: init.headers,
      body: init.body,
      signal: ctrl.signal,
    });
    return { status: res.status };
  } finally {
    clearTimeout(t);
  }
}

/** Drain recorded/failed outbox rows when delivery is fully configured. Default: no-op. */
export async function deliverRecordedWebhooks(
  env: NodeJS.ProcessEnv = process.env,
  opts?: {
    now?: Date;
    force?: boolean;
    id?: string;
    post?: typeof defaultPost;
  }
): Promise<{ delivered: number; failed: number; dead: number; skipped: number; reason?: string; attempts: unknown[] }> {
  const ready = webhookDeliveryReady(env);
  if (!ready.ok) {
    return { delivered: 0, failed: 0, dead: 0, skipped: 0, reason: ready.reason, attempts: [] };
  }
  const now = opts?.now ?? new Date();
  const params: unknown[] = [];
  const clauses = [`status IN ('recorded', 'failed')`, `attempt_count < 5`];
  if (opts?.id) {
    params.push(opts.id);
    clauses.push(`id = $${params.length}`);
  }
  if (!opts?.force) {
    params.push(now.toISOString());
    clauses.push(`(next_retry_at IS NULL OR next_retry_at <= $${params.length}::timestamptz)`);
  }
  const rows = await q<OutboxRow>(
    `SELECT id, event, entity_kind, entity_id, payload, status, attempt_count, next_retry_at, last_error
     FROM webhook_outbox
     WHERE ${clauses.join(' AND ')}
     ORDER BY created_at ASC, id ASC`,
    params
  );
  return deliverOutboxRows(rows, {
    env,
    now,
    post: opts?.post ?? defaultPost,
    onSuccess: async (row: OutboxRow, when: Date) => {
      await q(
        `UPDATE webhook_outbox
         SET status = 'delivered', delivered_at = $2, last_error = NULL, next_retry_at = NULL,
             attempt_count = attempt_count + 1
         WHERE id = $1 AND status <> 'delivered'`,
        [row.id, when.toISOString()]
      );
    },
    onFailure: async (row: OutboxRow, info: { error: string; nextAttempts: number; dead: boolean; nextRetryAt: Date | null; now: Date }) => {
      await q(
        `UPDATE webhook_outbox
         SET status = $2, last_error = $3, next_retry_at = $4, attempt_count = $5
         WHERE id = $1 AND status <> 'delivered'`,
        [
          row.id,
          info.dead ? 'dead' : 'failed',
          info.error,
          info.nextRetryAt ? info.nextRetryAt.toISOString() : null,
          info.nextAttempts,
        ]
      );
    },
  });
}
