# OfficeForge

OfficeForge is an open-source CRM and office platform for small service businesses. The app UI currently brands itself **Oak Office**. It is the office system of record for contacts, companies, deals, tickets, boards, follow-up sequences, marketing intake, and reporting.

The companion field product (Oak Field / Field Oak) is a separate codebase. The two systems are designed to sync over an API. This repository contains only the office app.

The demo is built around fake data. Sequences, webhooks, and other outbound actions stay off unless you turn them on.

## Features

- **Dashboard** — pipeline totals, won revenue, ticket workload, and open tasks
- **CRM** — companies and contacts, record pages, duplicate review, and global search
- **Deals pipeline** — stages, probabilities, amounts, and lost reasons
- **Tickets** — pipelines, assignment, priority, and SLA dates
- **Boards** — kanban, table, and date-grouped views over jobs and deals
- **Activities** — notes, tasks, calls, and meetings on CRM records (logged only; nothing is sent)
- **Follow-up sequences** — multi-step enrollments with dry-run; no email or SMS is sent by default
- **Marketing** — campaigns, intake forms, conditional fields, dedupe, and attribution
- **Follow-up queue** — overdue, today, this week, and quiet deals (behind `FF_FOLLOW_UPS`)
- **CSV export** — contacts, companies, deals, and related records
- **Field sync** — authenticated push/retry/reconciliation endpoints for the field app
- **Webhooks** — recorded outbox events; delivery stays off until URL, signing secret, and `OFFICE_WEBHOOK_DELIVERY` are set
- **Setup checklist** — shows whether required environment variables are present, never their values
- **Demo gate** — optional shared passcode for hosted demos

Feature flags stay off by default. See `app-v1/.env.example` for every name the app reads.

## Tech stack

- [Next.js](https://nextjs.org/) 15 and [React](https://react.dev/) 19
- TypeScript
- PostgreSQL via [`pg`](https://node-postgres.com/)
- Node.js test runner for unit and integration tests
- Playwright and axe-core for the flags-off browser check

The Next.js app lives in `app-v1/`. Run npm scripts from that directory.

## Local setup

You need Node.js 20+, npm, and a local PostgreSQL database. Do not point these commands at a hosted database.

1. Clone the repository and install dependencies:

```bash
git clone https://github.com/Forgesoftware247/officeforge.git
cd officeforge/app-v1
npm ci
```

2. Copy the example environment file and fill in placeholders only. Never commit a real `.env` file, password, or connection string.

```bash
cp .env.example .env.local
```

`app-v1/.env.example` lists every variable. For local development the important ones are:

```bash
# Required for a working local database. Use your own local Postgres URL.
DATABASE_URL=

# Optional. Leave empty to skip the demo passcode gate on localhost.
OFFICE_DEMO_PASSWORD=

# Leave unset. This flag writes schema and seed data and is for throwaway local databases only.
OF_DEMO_SETUP=
```

A typical local URL looks like `postgres://postgres@localhost:5432/officeforge_dev`. Put that value in `.env.local` or export it in your shell. Do not paste production credentials into git, issues, or chat.

3. Create the local database and apply schema plus seed data:

```bash
createdb officeforge_dev
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:local
```

`npm run db:local` refuses any host that is not localhost. To start over:

```bash
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:local -- --reset
```

4. Start the app:

```bash
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Leave `OFFICE_DEMO_PASSWORD` unset locally to skip the passcode screen.

Optional richer fake demo data (invented names, `@example.com` emails, and `555-01xx` phones):

```bash
DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:demo
```

More detail is in [`docs/local-dev.md`](docs/local-dev.md).

## Tests and build

From `app-v1/`:

```bash
npm run typecheck
npm test
npm run build
```

`npm test` runs typecheck, then the unit tests. There is no separate lint script.

Integration tests need a throwaway local database. They reset that database:

```bash
createdb officeforge_test
npm run build
OF_TEST_DATABASE_URL=postgres://postgres@localhost:5432/officeforge_test npm run test:integration
```

The flags-off ship check is:

```bash
npm run release:check
```

## Project layout

| Path | What it is |
| --- | --- |
| `app-v1/` | Next.js app, schema, tests, and `.env.example` |
| `docs/` | Local development notes, release checklist, and UI screenshots |
| `scripts/` | Release check and other repo scripts |
| `ARCHITECTURE.md` | Product split, API contract, and build slices |

## Security

- Keep secrets in the environment, never in source.
- Use `.env.example` as the template. `.env` and `.env.*` are gitignored.
- `/api/demo-setup` stays disabled unless `OF_DEMO_SETUP` is explicitly enabled, and only against a throwaway database.
- Outbound webhook delivery stays off unless you set the delivery flag, URL, and signing secret.

## License

This project is licensed under the MIT License. See [`LICENSE`](LICENSE).

Copyright (c) 2026 Forge Software / Tray Anderson.
