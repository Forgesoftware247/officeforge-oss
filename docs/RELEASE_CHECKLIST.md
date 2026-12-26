# Flags-off release checklist

This is the checklist for shipping Oak Office with every feature flag left
off. Nothing in this file turns a flag on, applies a database migration,
changes a Vercel setting, deploys, or sends email or text. Those stay
the owner's actions.

Any change to a sign-in or account form must also meet the autofill
checklist in [`AUTH_FORMS.md`](AUTH_FORMS.md).

Run the check from a clean checkout of the commit you intend to ship:

```bash
cd app-v1 && npm run release:check
```

That command does four things:

1. Lists every feature flag and every other environment variable the app
   reads, and fails if the code reads a name that `app-v1/.env.example`
   does not describe. It does not print values.
2. Typechecks and runs the unit tests.
3. Builds the app.
4. Runs the flags-off browser smoke against a **local** throwaway
   database (`OF_TEST_DATABASE_URL`). That database is reset. The smoke
   refuses a hosted database, and it refuses to start if any `FF_*`
   variable is set in the shell. It also opens the core screens at
   390×844 and fails on a WCAG 2.1 A/AA axe violation.

The smoke signs in, lists and creates and edits a contact, uses the deals
pipeline, opens the My Tasks board and checks its links, searches, and
downloads CSV. On a 390×844 phone viewport it runs axe-core (WCAG 2.1 A
and AA) against sign-in, the dashboard, the workspace, a contact, a
company, the pipeline, and search. That pass also fails if the page
overflows sideways, a nav label does not fit its tab, a control or record
link is under 44px, or a focused field sits under the bottom nav. The
follow-up queue stays hidden. Before sign-in it calls `GET /api/health`
(HTTP 200, not degraded, once the throwaway database has the office
tables) and `POST /api/client-errors` (404). It fails if any page requests
`/api/client-errors`. A second copy of the app
is started with no `DATABASE_URL` and must show a clear message instead of
crashing, and `GET /api/health` on that copy is still HTTP 200 with
`degraded` true. Demo setup stays off. Nothing is charged and nothing is sent.

The browser half needs Playwright, which is a dev dependency. CI installs
Chromium before the check. On a laptop, either run
`npx playwright install chromium` or set `CHROME` to a Chrome binary.
`OF_TEST_DATABASE_URL` must be a local Postgres URL; the check resets that
database and refuses a hosted one.

CI runs the same command on every pull request, on a throwaway Postgres
that exists only on the runner.

## Feature flags

Unset is the safe value. Do not change a default as part of a flags-off
ship.

| Flag | Default when unset | What it does | Before turning it on |
|---|---|---|---|
| `FF_FOLLOW_UPS` | Off. Only the exact value `on` enables it. | Shows a read-only follow-up queue: open tasks that are overdue, due today, or due this week, plus open deals that have gone quiet. | The database is connected and the existing tables are already there (this flag does not add a migration). Confirm the page only reads. It must not send email or text. Set `OFFICE_TIME_ZONE` only if the office is not in America/Chicago. Turn it on for one Preview first, and only after the owner says so. |
| `FF_THEME` | `navy` | Picks the color palette: `navy`, `ember`, or `slate`. | The value is one of those three words. No migration. No other flag. Unset is already navy, which is the palette a flags-off ship uses. |
| `FF_THEME_MODE` | `light` | Picks `light`, `dark`, or `auto` (follow the phone). | The value is one of those three words. No migration. Unset is already light. |
| `OF_CLIENT_ERRORS` | Off. Only the exact value `on` enables it. | Lets the browser report a JavaScript error: the page route, a short message, a trimmed stack, and the app version. Emails, phone numbers, and form fields are stripped. The server writes one JSON log line and stores nothing. | No migration and no new table. With it off, the reporter is not mounted and `POST /api/client-errors` is 404, so the page matches a flags-off ship. Turn it on for one Preview first, and only after the owner says so. |

`OF_DEMO_SETUP` is not an `FF_` flag, but it is a switch. Default is off.
When it is `on`, `1`, or `true`, `/api/demo-setup` writes the schema and
the demo seed into whatever `DATABASE_URL` points at. Leave it unset on
the shared demo and on production. Use it only against a throwaway local
database, and only after the owner says so.

`FF_DEAL_HISTORY` is **not in this branch**. It lives on draft pull request
#18 (`feat/deal-stage-history`), switched off by default there, with a
draft migration file that this branch does not contain. Do not merge that
pull request, and do not apply `migrations/draft/0001_deal_stage_events.sql`,
as part of a flags-off ship. The release check fails if that migration
shows up in the schema or in this tree. Before anyone turns
`FF_DEAL_HISTORY` on later: the owner applies that file himself, on purpose, to
the database he names. Then the flag can be set to `on` on a Preview.
Not before.

## Environment variables production needs

Names only. Set the values in the Vercel dashboard. Never paste them into
git, chat, or this file.

**Required for a flags-off ship**

- `DATABASE_URL` — the office Postgres database.
- `OFFICE_DEMO_PASSWORD` — the demo passcode. If this is missing, the gate
  does not lock.

**Leave unset**

- `FF_FOLLOW_UPS`
- `FF_THEME` (unset already means navy)
- `FF_THEME_MODE` (unset already means light)
- `OF_DEMO_SETUP`
- `OF_CLIENT_ERRORS`
- `SYNC_API_KEY`
- `OFFICE_WEBHOOK_DELIVERY`
- `OFFICE_WEBHOOK_OUTBOUND_URL`
- `OFFICE_WEBHOOK_SIGNING_SECRET`
- `BLOB_READ_WRITE_TOKEN` (My Tasks notes then stay on the device; Export notes still works)
- `MY_TASKS_READ_TOKEN`
- `MY_TASKS_STATE_URL`
- `OFFICE_TIME_ZONE` (unset means America/Chicago; only read by the follow-up queue)

`NODE_ENV` and `VERCEL_ENV` are set by Node and by Vercel. Do not set them
by hand to turn a feature on. `VERCEL_GIT_COMMIT_SHA` is set by Vercel to
the git commit of the deployment. `GET /api/health` prints the first 12
hex characters when that value is a commit sha. Do not set it by hand. It
is not a secret, and the health response never includes a connection string.

After a deploy, `GET /api/health` should be HTTP 200 with `degraded` false
when the database is up and the office tables are present. A down database
or a missing table is still HTTP 200, with `degraded` true. That check
does not write to the database.

There is no Stripe key in this app's production list. Do not add one for
this ship. Do not send email or SMS.

`OF_TEST_DATABASE_URL` is only for the release check's throwaway local
database. It is not a production setting.

## Ship and rollback

This checklist does not deploy. When the owner is ready, he deploys this commit
with the required variables set and every flag still unset. Confirm the
everyday pages (Dashboard, Tasks, Pipeline, Workspace, Search) and that
Follow-ups is not in the navigation.

If that deploy is wrong, promote the previous Vercel deployment. That
points production back at the previous build. It does not change
environment variables and it does not touch the database. No schema
rollback is required, because this ship applies no migration. Do not "fix"
a bad deploy by turning a flag on.
