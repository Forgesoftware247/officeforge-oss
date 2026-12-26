// Edge cases for the CRM pages and routes: empty data, long text, emoji,
// odd phone numbers, malformed ids and JSON, impossible dates, huge
// amounts, CSV, search, duplicates, and two people saving at once.
// Runs after the other integration files (the z- prefix). Local Postgres only.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { applyLocalSchema, isLocalDatabaseUrl } from '../../scripts/local-db.mjs';

const DB_URL = process.env.OF_TEST_DATABASE_URL?.trim();
const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.OF_EDGE_PORT || 3311);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSCODE = randomBytes(12).toString('hex');

let server;
let cookie = '';

async function waitForServer(timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(`${BASE}/unlock`, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('next start did not come up in time');
}

function req(path, { method = 'GET', body, headers = {}, auth = true, raw } = {}) {
  const payload = raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body);
  return fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(auth && cookie ? { cookie } : {}),
      ...headers,
    },
    body: payload,
  });
}

async function json(path, opts) {
  const res = await req(path, opts);
  const text = await res.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 300) }; }
  return { status: res.status, body, headers: res.headers };
}

// Hold a row lock, wait until the app's UPDATE is blocked on it, then
// change a different column and release. A patch that rewrites every
// column puts the old value back; a patch that writes only what was sent
// keeps the other change.
async function patchWhileLocked({ table, id, path, patch, overwriteSql, overwriteParams }) {
  const hold = new pg.Client({ connectionString: DB_URL });
  const watch = new pg.Client({ connectionString: DB_URL });
  await hold.connect();
  await watch.connect();
  let open = true;
  try {
    await hold.query('BEGIN');
    await hold.query(`SELECT id FROM ${table} WHERE id = $1 FOR UPDATE`, [id]);
    const pending = json(path, { method: 'PATCH', body: patch });
    const deadline = Date.now() + 15_000;
    let blocked = false;
    while (Date.now() < deadline) {
      const { rows } = await watch.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE wait_event_type = 'Lock' AND query ILIKE $1 LIMIT 1`,
        [`%${table}%`],
      );
      if (rows.length) { blocked = true; break; }
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(blocked, true, `${path} never waited on the ${table} row lock`);
    await hold.query(overwriteSql, overwriteParams);
    await hold.query('COMMIT');
    open = false;
    const saved = await pending;
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
  } finally {
    if (open) await hold.query('ROLLBACK').catch(() => {});
    await hold.end();
    await watch.end();
  }
}

describe('CRM edge cases', { skip: !DB_URL && 'OF_TEST_DATABASE_URL not set' }, () => {
  before(async () => {
    assert.ok(isLocalDatabaseUrl(DB_URL), 'OF_TEST_DATABASE_URL must be a local database');
    assert.ok(existsSync(join(APP_DIR, '.next', 'BUILD_ID')), 'run npm run build first');
    await applyLocalSchema(DB_URL, { reset: true, log: () => {} });
    server = spawn(process.execPath, [join(APP_DIR, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
      cwd: APP_DIR,
      env: { ...process.env, DATABASE_URL: DB_URL, OFFICE_DEMO_PASSWORD: PASSCODE, DISABLE_DEMO_GATE: 'false', OF_DEMO_SETUP: '', SYNC_API_KEY: '', OFFICE_WEBHOOK_DELIVERY: '' },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    server.stderr.on('data', (d) => process.stderr.write(`[next-edges] ${d}`));
    await waitForServer();
    const res = await req('/api/office-gate', { method: 'POST', body: { password: PASSCODE }, auth: false });
    assert.equal(res.status, 200);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  });

  after(async () => {
    server?.kill('SIGTERM');
    if (!DB_URL) return;
    const client = new pg.Client({ connectionString: DB_URL });
    await client.connect();
    try {
      await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    } finally {
      await client.end();
    }
  });

  test('malformed JSON bodies are 400, not 500', async () => {
    for (const path of ['/api/contacts', '/api/companies', '/api/deals', '/api/tickets', '/api/activities']) {
      const nul = await json(path, { method: 'POST', raw: 'null' });
      assert.equal(nul.status, 400, `${path} null → ${nul.status} ${JSON.stringify(nul.body)}`);
      const arr = await json(path, { method: 'POST', raw: '[]' });
      assert.equal(arr.status, 400, `${path} array → ${arr.status}`);
    }
  });

  test('a null byte in a name is 400, not a database 500', async () => {
    const res = await json('/api/contacts', { method: 'POST', body: { display_name: 'Ada\u0000Lovelace' } });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.match(res.body.error, /unsupported character/);
  });

  test('an impossible due date is 400, not a database 500', async () => {
    const contact = await json('/api/contacts', { method: 'POST', body: { display_name: 'Due Date Person' } });
    assert.equal(contact.status, 200, JSON.stringify(contact.body));
    const ticket = await json('/api/tickets', {
      method: 'POST',
      body: { title: 'Leap check', contact_id: contact.body.contact.id, sla_due_at: '2026-02-30T15:00:00Z' },
    });
    assert.equal(ticket.status, 400, JSON.stringify(ticket.body));
    const activity = await json('/api/activities', {
      method: 'POST',
      body: { kind: 'task', title: 'Call', contact_id: contact.body.contact.id, due_at: '2026-11-31T12:00:00Z' },
    });
    assert.equal(activity.status, 400, JSON.stringify(activity.body));
    const ok = await json('/api/tickets', {
      method: 'POST',
      body: { title: 'Real date', contact_id: contact.body.contact.id, sla_due_at: '2024-02-29T15:00:00Z' },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });

  test('a huge amount_cents is 400, not a database 500', async () => {
    const res = await json('/api/deals', { method: 'POST', body: { name: 'Too big', amount_cents: 1e21 } });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.match(res.body.error, /safe integer/);
  });

  test('optional fields can be omitted, and emoji plus a long name round-trip', async () => {
    const longName = `Long 😀 ${'A'.repeat(4000)}`;
    const created = await json('/api/contacts', { method: 'POST', body: { display_name: longName } });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    assert.equal(created.body.contact.email, null);
    assert.equal(created.body.contact.phone, null);
    const got = await json(`/api/contacts/${created.body.contact.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.body.contact.display_name, longName);
    const page = await req(`/contacts/${created.body.contact.id}`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.ok(html.includes('Long 😀'));
    const found = await json('/api/search?q=' + encodeURIComponent('Long 😀'));
    assert.equal(found.status, 200);
    assert.ok(found.body.groups.contact.some((c) => c.id === created.body.contact.id));
  });

  test('search survives wildcard characters and finds odd phone formats', async () => {
    const company = await json('/api/companies', { method: 'POST', body: { name: '50%_off\\ Co', phone: '(601) 555-0199' } });
    assert.equal(company.status, 200, JSON.stringify(company.body));
    const wild = await json('/api/search?q=' + encodeURIComponent('50%_off\\'));
    assert.equal(wild.status, 200, JSON.stringify(wild.body));
    assert.ok(wild.body.groups.company.some((c) => c.id === company.body.company.id));

    const stored = await json('/api/contacts', {
      method: 'POST',
      body: { display_name: 'Pat Ext', phone: '(601) 555-0199', email: 'pat-ext@example.com' },
    });
    const withExt = await json('/api/contacts', {
      method: 'POST',
      body: { display_name: 'Pat Line', phone: '601.555.0199 x3', email: 'pat-line@example.com' },
    });
    assert.equal(stored.status, 200);
    assert.equal(withExt.status, 200);
    const byExt = await json('/api/search?q=' + encodeURIComponent('601-555-0199 ext. 3'));
    assert.equal(byExt.status, 200, JSON.stringify(byExt.body));
    const ids = byExt.body.groups.contact.map((c) => c.id);
    assert.ok(ids.includes(stored.body.contact.id), 'extension query missed the plain number');
    assert.ok(ids.includes(withExt.body.contact.id), 'extension query missed the x3 number');

    const deal = await json('/api/deals', {
      method: 'POST',
      body: { name: 'Cents Check 😀', contact_id: stored.body.contact.id, amount_cents: 1250 },
    });
    assert.equal(deal.status, 200, JSON.stringify(deal.body));
    const note = await json('/api/activities', {
      method: 'POST',
      body: { kind: 'note', body: 'Deal-only note', deal_id: deal.body.deal.id },
    });
    assert.equal(note.status, 200, JSON.stringify(note.body));

    const dup = await req('/contacts/duplicates');
    assert.equal(dup.status, 200);
    const dupHtml = (await dup.text()).replace(/<!--[\s\S]*?-->/g, '');
    assert.ok(dupHtml.includes('Same phone'));
    assert.ok(dupHtml.includes('Pat Ext'));
    assert.ok(dupHtml.includes('Pat Line'));
    assert.match(dupHtml, /1 deal · 0 tickets · 1 activity/);

    const workspace = await req('/workspace');
    assert.equal(workspace.status, 200);
    const ws = await workspace.text();
    assert.ok(ws.includes('Cents Check 😀'));
    assert.ok(ws.includes('— $12.50'), 'a $12.50 deal showed without the trailing zero');
  });

  test('two overlapping edits keep both changes', async () => {
    const contact = await json('/api/contacts', {
      method: 'POST',
      body: { display_name: 'Alice Concurrent', phone: '111' },
    });
    const id = contact.body.contact.id;
    await patchWhileLocked({
      table: 'contacts',
      id,
      path: `/api/contacts/${id}`,
      patch: { phone: '222' },
      overwriteSql: `UPDATE contacts SET display_name = 'Bob Concurrent' WHERE id = $1`,
      overwriteParams: [id],
    });
    const got = await json(`/api/contacts/${id}`);
    assert.equal(got.body.contact.display_name, 'Bob Concurrent');
    assert.equal(got.body.contact.phone, '222');

    const company = await json('/api/companies', { method: 'POST', body: { name: 'Concurrent Co', phone: '111' } });
    const cid = company.body.company.id;
    await patchWhileLocked({
      table: 'companies',
      id: cid,
      path: `/api/companies/${cid}`,
      patch: { phone: '555-0100' },
      overwriteSql: `UPDATE companies SET website = 'https://kept.example' WHERE id = $1`,
      overwriteParams: [cid],
    });
    const co = await json(`/api/companies/${cid}`);
    assert.equal(co.body.company.website, 'https://kept.example');
    assert.equal(co.body.company.phone, '555-0100');

    const note = await json('/api/activities', {
      method: 'POST',
      body: { kind: 'note', title: 'original title', body: 'original body', contact_id: id },
    });
    const aid = note.body.activity.id;
    await patchWhileLocked({
      table: 'activities',
      id: aid,
      path: `/api/activities/${aid}`,
      patch: { title: 'new title' },
      overwriteSql: `UPDATE activities SET body = 'kept body' WHERE id = $1`,
      overwriteParams: [aid],
    });
    const act = await json(`/api/activities/${aid}`);
    assert.equal(act.body.activity.title, 'new title');
    assert.equal(act.body.activity.body, 'kept body');
  });

  test('CSV export keeps emoji and neutralizes formulas', async () => {
    const created = await json('/api/contacts', {
      method: 'POST',
      body: { display_name: '=HYPERLINK("http://x")', email: 'formula@example.com', phone: '+1 (601) 555-0100' },
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const res = await req('/api/export/contacts');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
    const csv = await res.text();
    assert.ok(csv.includes("'=HYPERLINK"));
    assert.ok(csv.includes('formula@example.com'));
    const emoji = await json('/api/contacts', { method: 'POST', body: { display_name: 'Export 😀' } });
    const again = await req('/api/export/contacts');
    assert.ok((await again.text()).includes('Export 😀'));
    assert.equal(emoji.status, 200);
  });

  test('pages and malformed links do not 500', async () => {
    for (const path of ['/', '/pipeline', '/workspace', '/search', '/search?q=%25_%5C', '/contacts/duplicates', '/setup']) {
      const res = await req(path);
      assert.equal(res.status, 200, path);
      const html = await res.text();
      assert.ok(!html.includes('postgres:postgres'), `${path} leaked the database url`);
      assert.ok(!html.includes('officeforge_test'), `${path} leaked the database name`);
    }
    const badContact = await req('/contacts/not-a-uuid');
    assert.ok(badContact.status < 500, `contact junk id → ${badContact.status}`);
    const badHtml = await badContact.text();
    assert.ok(
      badHtml.includes('NOT FOUND') || badHtml.includes('isn&apos;t here') || badHtml.includes("isn't here"),
      'malformed contact link did not show the not-found page',
    );
    const badCompany = await req('/companies/' + encodeURIComponent('%%%'));
    assert.ok(badCompany.status < 500, `company junk → ${badCompany.status}`);
    const short = await json('/api/search?q=a');
    assert.equal(short.status, 200);
    assert.equal(short.body.total, 0);
    const badId = await json('/api/deals/not-a-uuid', { method: 'PATCH', body: { name: 'x' } });
    assert.ok([400, 404].includes(badId.status), `deal junk id → ${badId.status}`);
  });

  test('an empty database still renders every page', async () => {
    const client = new pg.Client({ connectionString: DB_URL });
    await client.connect();
    try {
      await client.query(`TRUNCATE
        form_submission_values, form_submissions, intake_form_fields, intake_forms,
        sequence_step_executions, sequence_step_progress, sequence_exit_events,
        sequence_enrollments, sequence_steps, sequences,
        activities, board_items, tickets, deals, contacts, companies,
        campaigns, webhook_outbox, sync_log, external_id_map, board_columns, boards
        RESTART IDENTITY CASCADE`);
    } finally {
      await client.end();
    }
    const home = await req('/');
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.ok(!homeHtml.includes('NaN'), homeHtml.slice(0, 400));
    const workspace = await req('/workspace');
    assert.equal(workspace.status, 200);
    assert.ok((await workspace.text()).includes('No companies yet'));
    const pipeline = await req('/pipeline');
    assert.equal(pipeline.status, 200);
    const duplicates = await req('/contacts/duplicates');
    assert.equal(duplicates.status, 200);
    assert.ok((await duplicates.text()).includes('No likely duplicates'));
    const search = await req('/search?q=ada');
    assert.equal(search.status, 200);
    assert.ok((await search.text()).includes('No matches'));
    const setup = await req('/setup');
    assert.equal(setup.status, 200);
  });
});
