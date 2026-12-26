# Oak Office local development

Everything here runs against a **local** Postgres. Hosted databases (Neon,
Vercel) are never touched by these commands: `scripts/local-db.mjs` refuses
any `DATABASE_URL` whose host is not `localhost`, `127.0.0.1`, `::1`, or a
unix socket.

## 1. Local database

```bash
createdb officeforge_dev
cd app-v1
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:local
# start over from scratch:
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:local -- --reset
```

The script applies every SQL block from `lib/schema.ts` (the same source
`/api/demo-setup` uses) in dependency order and prints row counts. It is
idempotent: running it twice changes nothing. It never prints the URL.

## 2. Run the app

```bash
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run dev
```

Leave `OFFICE_DEMO_PASSWORD` unset locally to skip the passcode gate. The hosted demo currently bypasses the gate unless `DISABLE_DEMO_GATE=false`. Set that value when you need to exercise the unlock screen.

## 3. Tests

| Command | Needs | Covers |
| --- | --- | --- |
| `npm test` | nothing | typecheck + unit tests |
| `npm run test:integration` | `npm run build` and `OF_TEST_DATABASE_URL` | schema apply/idempotency, passcode gate, every page renders with real data, demo-setup, CRM API round trip, malformed ids never 500 |

```bash
createdb officeforge_test
npm run build
OF_TEST_DATABASE_URL=postgres://postgres@localhost:5432/officeforge_test npm run test:integration
```

The integration suite **resets** the database at `OF_TEST_DATABASE_URL`
(drops the public schema). Point it at a throwaway database. Without the
variable, the database tests are skipped and only the guard tests run.

CI runs the same suite against a `postgres:17` service container on every
pull request (job "Postgres smoke tests").

## 4. Richer demo data (local only)

```bash
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:demo
# take it back out (only rows whose id starts with de000000-):
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:demo -- --remove
```

Adds a fake home-services office on top of the base seed: 10 companies,
18 contacts, 16 deals across every stage, 6 tickets (one past its SLA), and
12 activities (some tasks overdue). Dates are relative to today, so the
dashboard always looks current. Invented names, `@example.com` emails, and
`555-01xx` phones only. Rows are inserted directly, so no webhook outbox rows
are created. `--remove` is one transaction; it rolls back if you linked
your own records to a demo row. Refuses any non-local host.
