#!/usr/bin/env node
// Read My Tasks done toggles and notes from the state API.
//
// This script:
//   MY_TASKS_READ_TOKEN=... node scripts/read-my-tasks-state.mjs [url]
// The token lives only in the environment, never in git. Don't print it.
// If the preview has no demo passcode and no token, the API will not
// return notes; use the Export notes file instead.

const DEFAULT_URL = process.env.MY_TASKS_STATE_URL || 'http://localhost:3000/api/my-tasks/state';
const url = process.argv[2] || DEFAULT_URL;
const token = (process.env.MY_TASKS_READ_TOKEN || '').trim();

const headers = { accept: 'application/json' };
if (token) headers.authorization = `Bearer ${token}`;

const res = await fetch(url, { headers, cache: 'no-store' });
const body = await res.text();
let data;
try { data = JSON.parse(body); } catch {
  console.error(`HTTP ${res.status}: response was not JSON`);
  process.exit(1);
}
if (!res.ok) {
  console.error(`HTTP ${res.status}: ${data.message || data.error || 'request failed'}`);
  process.exit(1);
}
const tasks = data.tasks || {};
const rows = Object.entries(tasks).map(([id, row]) => ({
  id,
  done: row.done === true,
  column: row.column || null,
  action: row.action || null,
  actedAt: row.actedAt || null,
  notes: row.notes || '',
}));
console.log(JSON.stringify({
  ok: true,
  storage: data.storage || null,
  updatedAt: data.updatedAt || null,
  edgeConfigId: data.edgeConfigId || 'ecfg_example_officeforge_demo',
  count: rows.length,
  done: rows.filter((r) => r.done).map((r) => r.id),
  withNotes: rows.filter((r) => r.notes).map((r) => ({ id: r.id, notes: r.notes })),
  tasks: rows,
}, null, 2));
