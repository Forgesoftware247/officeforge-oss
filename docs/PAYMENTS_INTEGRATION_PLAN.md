# Oak Office ↔ Stripe payments — integration plan (draft, TEST MODE)

Status: plan only, with no code or schema changes in Oak Office. Field Oak's implementation is
Forgesoftware247/fieldforge PR #18 (`feature/stripe-payments`, section 48, `docs/PAYMENTS.md`).

## Principle: one payment engine, owned by Field Oak
The ownership split puts **invoices in Field Oak**, so Field Oak stays the only system that talks to
Stripe, holds the Connect account id, receives Stripe webhooks, and posts payments to the invoice and ledger.
Oak Office **does not get Stripe keys**, does not hold card data, and does not run a second Stripe webhook.
That keeps us at one platform account, one webhook, one idempotency story, and no double posting.

## What office users get, and how
| Office need | How Oak Office does it |
|---|---|
| See if an invoice is paid / partly paid / failed | Mirror of Field Oak `invoice.paid` (+ new `invoice.payment_failed`, `invoice.payment_processing`) webhooks onto the deal/contact timeline (existing sync log) |
| Send a customer a pay link | `POST /v1/invoices/{id}/pay-link` on Field Oak → returns the stable `/pay/<token>` URL; Oak Office drops it into an O5 sequence/email template. Sending stays behind the existing "no real sends" gate |
| Take a card over the phone | Deep link to Field Oak's invoice "Card by phone" screen (Stripe Payment Element) for v1. Embedding it in Oak Office would need Field Oak to mint a PaymentIntent for Oak Office's origin. Phase 2 |
| Autopay status on a contact | Read-only field mirrored from Field Oak (`service_plans.autopay` + saved method brand/last4) |
| Revenue on dashboards (O6) | Sum of mirrored `invoice.paid` amounts. No Stripe API calls from Oak Office |

## Work items (when the owner green-lights)
1. **Field Oak** (small, after PR #18):
   - Add `GET /v1/invoices/{id}/payment-status` and `POST /v1/invoices/{id}/pay-link` to the sync API (same API-key auth as the other `/v1` routes).
   - Emit `invoice.paid`, `invoice.payment_failed`, and `invoice.payment_processing` from the Stripe webhook path into the existing outbox.
2. **Oak Office**:
   - Handle those events in the inbound sync route: timeline entry plus deal "paid" stage hint.
   - Add a "Copy pay link" button on deals that have a linked Field Oak invoice.
   - Add a read-only payment badge on contacts/deals.
3. **Tests**:
   - Contract tests for the two endpoints and the event payloads (ids and amounts only, no card data).
   - Replayed events stay no-ops.

## Explicitly out of scope
- A second Stripe account or Connect platform.
- Stripe keys in Oak Office.
- Any DATABASE_URL change.
- Live mode.
- Application fees: these need the owner's written OK.
- Terminal/Tap to Pay: this is Field Oak phase 2.
