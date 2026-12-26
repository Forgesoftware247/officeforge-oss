import { NextRequest, NextResponse } from 'next/server';
import { isSyncAuthorized } from '@/lib/sync-auth';
import { deliverRecordedWebhooks, webhookDeliveryReady } from '@/lib/webhooks';

// On-demand outbox drain. There is NO scheduler — delivery happens only
// when this endpoint is POSTed, and only when OFFICE_WEBHOOK_DELIVERY is
// on with a URL and signing secret. Auth: demo cookie or sync API key,
// same as /api/sync/*. This route never sends email or SMS.
export async function POST(req: NextRequest) {
  if (!(await isSyncAuthorized(req))) {
    return NextResponse.json(
      { ok: false, error: 'sync auth required: demo cookie or x-officeforge-sync-key' },
      { status: 401 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const force = body.force === true;
  const id = typeof body.id === 'string' && body.id ? body.id : undefined;
  const ready = webhookDeliveryReady(process.env);
  if (!ready.ok) {
    return NextResponse.json({ ok: true, delivered: 0, failed: 0, dead: 0, skipped: 0, reason: ready.reason });
  }
  const result = await deliverRecordedWebhooks(process.env, { force, id });
  return NextResponse.json({ ok: true, ...result });
}
