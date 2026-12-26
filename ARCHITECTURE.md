# Oak Office — Architecture & API Contract (v0)

## SOW v2 — 2026-11-03 revision (the owner: "Muse makes the call — use what's useful, shelve the rest for after the product is out")

A reviewer memo (received 2026-11-03, written without inspecting the code)
proposed making Oak Office considerably more ambitious: a standalone business
operating platform rather than a Field Oak accessory. the owner delegated the
triage to Muse. This section records what was adopted, what was shelved, and
what stays unchanged. Everything below this section still stands unless this
section says otherwise.

**ADOPTED now — framing and design principles (build order unchanged):**
- Oak Office is a **standalone business operating platform**, not a
  Field Oak accessory. Field Oak is its specialized field-operations
  counterpart and its **first major vertical integration**. Together they
  function as one integrated business operating system without becoming one
  giant application. This sharpens, not replaces, the 2026-10-31
  two-software decision.
- Standalone product identity, now explicit as doctrine: its own identity,
  permissions, database ownership, APIs, and integration ecosystem.
- Multi-industry by design: generic record handling where it costs nothing;
  no industry-specific hardcoding in O2–O7 that would block other verticals.
  Field Oak-first, not Field Oak-only.
- Packaging: one codebase, three install targets — desktop web + mobile
  web/PWA now; dedicated iOS/Android via Capacitor wrapper and desktop
  PC/Mac via Tauri in the production phase (same decision as Field Oak,
  2026-10-27).
- Automation native, not bolt-on: **one** automation path (O5 sequences +
  sync webhooks), never a separate automation system per module. AI:
  deterministic rules first; LLM-powered reasoning gated on the still-open
  AI spend policy.
- Deep Field Oak integration, named: shared customer context, sales-to-job
  handoffs, project visibility, financial visibility.
- Launch doctrine: compete on the **essential workflows** at launch, with a
  credible path to broader parity — never claim HubSpot/Monday parity the
  product does not have.
- Build order UNCHANGED: O1 → O7, then sync hardening, then Field Oak tabs
  as API consumers.

**SHELVED for post-launch (after the product is out — recorded here so they
are neither lost nor silently rebuilt early):**
1. **Universal business object engine** (user-created custom record types +
   associations). Design constraint now: do not hardcode record types in
   O2–O7 where a generic shape costs nothing.
2. **Universal workflow engine** (visual cross-module automation). Design
   constraint now: the single automation path above; no second automation
   system per module.
3. **Organizational intelligence layer** (bottleneck diagnosis, e.g.
   "conversion is falling because estimates are slow to reach customers").
   Design constraint now: O6 dashboards instrument cross-module timings
   (estimate latency, handoff delays) so the layer has data to reason over
   later.
4. Integrations ecosystem/marketplace maturity and any full-parity claims —
   post-launch.

**UNCHANGED:** the Gate, the ownership split, the API contract, and O1's
status (built and deployed, still blocked on the owner setting DATABASE_URL
himself on the officeforge-demo project).

## Decision (the owner, 2026-10-31)
Field Oak and Oak Office are **two separate softwares that API to each other**.
This supersedes the Phase W plan that would have built the Monday.com + HubSpot
functionality *inside* Field Oak. The WHAT from the Monday/HubSpot study stands
(boards, pipelines, sequences, dashboards); the WHERE changes: that work lives
in Oak Office, and the two systems sync over an API.

## Ownership split (one owner per record — owner wins, no merge logic in v0)
- **Field Oak = field system of record:** jobs, dispatch/scheduling, field
  capture (Quote Builder, closeout, photos), estimates + pricebook, invoices,
  inventory/stock, time tracking, agent runtime, change orders.
- **Oak Office = office system of record:** CRM (contacts, companies, deals,
  tickets), boards / work management, deal + ticket pipelines, follow-up
  sequences, marketing/campaigns, dashboards + reporting, intake forms.
- **Shared records, synced both ways:** customers ↔ contacts/companies,
  leads ↔ deals (early stages), jobs ↔ board items, estimates/invoices ↔
  deal values, timeline/activity events.
- **What stays put for now:** Field Oak's existing Leads, Marketing,
  Sequences, Reviews, Forecast tabs are NOT rewritten in v0. They keep working
  as-is; becoming API consumers of Oak Office is later work, after the sync
  proves itself. No existing Field Oak feature is removed by this split.

## API contract v0
- **Transport:** REST + JSON, versioned (`/v1`). Demo first, fake data only.
- **Auth:** API key per environment in v0 (demo: shared demo key; production:
  per-organization keys — production auth is gated, see below).
- **Oak Office exposes:** `GET/POST /contacts`, `/companies`, `/deals`,
  `/tickets`, `/boards`, `/items`. Webhooks: `contact.created/updated`,
  `deal.stage_changed`, `ticket.created`.
- **Field Oak exposes:** `GET/POST /customers`, `/leads`, `/jobs`,
  `/estimates`, `/invoices`. Webhooks: `job.status_changed`,
  `job.completed`, `estimate.accepted`, `invoice.paid`.
- **Identity mapping:** each side stores the other side's record id
  (external-id mapping) so a sync never duplicates a record.
- **Conflict rule:** the owning system wins. The mirror side is read-only for
  that record. No G2-style merge reasoning across the API in v0.
- **Sync log:** every sync attempt (direction, record, outcome, timestamp) is
  recorded on the receiving side and visible in a sync-status view, so a
  failed sync is visible, never silent.
- **Demo sync model:** on-demand sync endpoints + webhook delivery between
  the two demo deployments. No real customer data, no real sends. Outbound webhook delivery (2026-11-15) is recorded-only until OFFICE_WEBHOOK_DELIVERY, a URL, and a signing secret are set and someone POSTs /api/webhooks/deliver; the worker is HMAC-signed, retried with backoff, and off by default.

## Build slices (Oak Office, in order)
- **O1 — Scaffold + API skeleton:** Oak Office app (same stack as Field Oak:
  Next.js + Postgres), contacts + companies, the external-id mapping, and the
  first sync endpoints both directions. Demo deployment, passcode-gated, fake
  data — same demo pattern as Field Oak.
- **O2 — Deals pipeline:** stages, probabilities, required fields, lost
  reasons; deal ↔ Field Oak lead/estimate value sync.
- **O3 — Boards:** kanban + table + calendar views over jobs and deals;
  board items mirror Field Oak job status via webhook.
- **O4 — Tickets:** ticket pipelines, assignment, SLA timers (service side).
- **O5 — Sequences:** multi-channel follow-up steps with reply/booking exit.
- **O6 — Dashboards + reporting:** pipeline, revenue, workload widgets.
- **O7 — Marketing + campaigns:** intake forms (conditional, dedup, routing),
  campaigns, attribution. Last — it depends on O1–O6 being solid.
- **Then:** sync hardening (retries, reconciliation job), and only then the
  question of Field Oak tabs consuming Oak Office via API.
- **Activities (2026-11-15):** notes, tasks, calls, and meetings on CRM
  records. Record-keeping only — not a second automation path, and never
  a send. Added after O1–O7 to close the most basic HubSpot-style gap
  (a timeline of what happened with a customer) without claiming parity.
- **CRM record pages (2026-11-15):** contacts and companies gained
  GET-by-id, PATCH, and a detail page listing the record's deals,
  tickets, enrollments, and activities. Create-only contacts were the
  next table-stakes gap after the timeline. Still no custom properties,
  lifecycle stages, or teams.

## Demo plan + gates (unchanged Gate)
- Both demos: passcode-gated, fake data only, no real sends/charges.
- Oak Office demo is its own deployment under the same demo-only pattern as
  Field Oak (free tier, no card, no spend).
- Production deployment, real data sync, real sends, and any spend still need
  the owner's exact approval per item. Nothing in this split widens the Gate.
- The Monday/HubSpot study page's build plan is still the feature reference;
  read its WHAT as Oak Office slices, not Field Oak tabs.

## Open items (for the owner, not blockers)
- Oak Office demo project setup rides with O1 (demo-only, same pattern).
- Field Oak tabs → API consumers: deferred until sync proves itself.
- Real-org auth + production sync: gated, after O1–O3 prove the contract.
