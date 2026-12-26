# My Tasks board

A file-backed board in Oak Office for demo task lists.

- Page: `/tasks` (nav label: Tasks)
- Columns: To do, Waiting on owner, In progress, Done
- Cards: title, project tag, priority, due date, links, numbered how-to steps
- Actions: **I've done this** toggle, a notes box, plus Approve, Kill, or Later
- Export notes: downloads a JSON file of done switches and notes

## How to update the task list

Edit and commit `app-v1/data/my-tasks.json`. Keep `id` values stable so done switches and notes still match.

- `project` must be one of: `Forge Software`, `Harbor Lawn Care`, `Forge Inventions`, `Sites & Links`.
- `priority` must be `high`, `medium`, or `low`.
- `column` must be `todo`, `waiting`, `in_progress`, or `done`.
- `due` is `YYYY-MM-DD` or `null`.
- `links` is an array of `{ "label", "href" }` with `https://` URLs.
- `steps` is an array of short how-to sentences.

The open-source seed uses invented names, `@example.com` emails, and `555` phone numbers only.

## How to read toggles and notes

1. **Export notes** on the board (always works).
2. If the server store is connected and the preview is authenticated, run:

```bash
node scripts/read-my-tasks-state.mjs
# or, with a read token that is never committed or pasted in chat:
MY_TASKS_READ_TOKEN=... node scripts/read-my-tasks-state.mjs
```

Pass a `/api/my-tasks/state` URL as the first argument if needed.

Do not paste tokens, database strings, or Stripe keys into chat, the notes box, or this file.

## Server store

Done switches and notes try to save to a private Vercel Blob store when `BLOB_READ_WRITE_TOKEN` is set. The API is `/api/my-tasks/state` (GET and PUT).

This API does not use Postgres, does not import `lib/db`, and ships no migrations. Do not point it at another product's database.

Auth:

- If `OFFICE_DEMO_PASSWORD` is set, the existing demo cookie is enough.
- A script may send `Authorization: Bearer $MY_TASKS_READ_TOKEN` or `x-my-tasks-token`.
- If this is a hosted preview/production deployment and neither the demo passcode nor a read token is set, the API refuses so notes cannot leak on a public URL. The board then uses localStorage plus **Export notes**.

## Boards and members

Three boards share one overlay store, so task ids are unique across all of them:

| Board | URL | Seed file |
| --- | --- | --- |
| Owner | `/tasks` | `app-v1/data/my-tasks.json` |
| Harbor Lawn Care | `/tasks/crew` | `app-v1/data/crew-tasks.json` |
| Other businesses (Forge Software, Forge Inventions) | `/tasks/other` | `app-v1/data/other-tasks.json` |

Members in the demo seed are Alex Rivera, Jordan Hale, and Casey. They are names for assigning tasks, **not login accounts**. A task's `assignee` must be a member id. Reassigned tasks may also carry `previousAssignee`.
