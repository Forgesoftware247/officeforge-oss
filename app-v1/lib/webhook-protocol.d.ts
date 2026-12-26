export const SIGNATURE_HEADER: string;
export const TIMESTAMP_HEADER: string;
export const DELIVERY_ID_HEADER: string;
export const EVENT_HEADER: string;
export const MAX_ATTEMPTS: number;
export const BACKOFF_CAP_MINUTES: number;
export const MAX_SKEW_MS: number;

export type DeliveryReady =
  | { ok: true; url: string; secret: string }
  | { ok: false; reason: string };

export function webhookDeliveryReady(env?: Record<string, string | undefined>): DeliveryReady;
export function signingPayload(timestamp: string | number, deliveryId: string, rawBody: string): string;
export function signWebhook(secret: string, timestamp: string | number, deliveryId: string, rawBody: string): string;
export function buildRawBody(row: Record<string, unknown>): string;
export function verifyWebhookSignature(input: {
  secret: string;
  signature?: string | null;
  timestamp?: string | number | null;
  deliveryId?: string | null;
  rawBody: string;
  nowMs?: number;
  maxSkewMs?: number;
}): { ok: true } | { ok: false; error: string };
export function backoffMs(attemptCount: number): number;
export function isEligible(row: { status?: string; attempt_count?: number; next_retry_at?: string | Date | null } | null, now: Date): boolean;
export function deliverOutboxRows(
  rows: Array<Record<string, unknown>>,
  deps: {
    env?: Record<string, string | undefined>;
    now?: Date;
    post: (url: string, init: { headers: Record<string, string>; body: string }) => Promise<{ status: number }>;
    onSuccess?: (row: Record<string, unknown>, now: Date) => Promise<void> | void;
    onFailure?: (row: Record<string, unknown>, info: {
      error: string;
      nextAttempts: number;
      dead: boolean;
      nextRetryAt: Date | null;
      now: Date;
    }) => Promise<void> | void;
  }
): Promise<{
  delivered: number;
  failed: number;
  dead: number;
  skipped: number;
  reason?: string;
  attempts: unknown[];
}>;
