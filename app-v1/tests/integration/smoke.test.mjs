// Postgres-backed end-to-end smoke tests for Oak Office.
//
// Runs against a LOCAL Postgres only (CI uses a postgres service container).
// Skipped unless OF_TEST_DATABASE_URL is set, so `npm test` stays fast and
// needs no database. Requires a prior `npm run build`.
//
//   OF_TEST_DATABASE_URL=postgres://postgres@localhost:5432/officeforge_test \
//     npm run build && npm run test:integration
//
// The database at OF_TEST_DATABASE_URL is RESET (public schema dropped)
// before the run. local-db.mjs refuses any non-local host, so this can
// never touch Neon or Vercel. The demo passcode is a random per-run value
// generated here; no real secret is read or printed.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { applyLocalSchema, isLocalDatabaseUrl, extractSqlBlocks } from '../../scripts/local-db.mjs';

const DB_URL = process.env.OF_TEST_DATABASE_URL?.trim();
const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.OF_TEST_PORT || 3310);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSCODE = randomBytes(12).toString('hex');
const silent = () => {};

const SEED = {
  company: 'aaaaaaaa-0000-4000-8000-000000000001',
  contact: 'bbbbbbbb-0000-4000-8000-000000000001',
  deal: 'cccccccc-0000-4000-8000-000000000001',
};

let server;
let cookie = '';

async function waitForServer(timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(`${BASE}/unlock`, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('next start did not come up in time');
}

function req(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  return fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(auth && cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function json(path, opts) {
  const res = await req(path, opts);
  return { status: res.status, body: await res.json() };
}

describe('local-db guard (no database needed)', () => {
  test('accepts only local hosts', () => {
    assert.equal(isLocalDatabaseUrl('postgres://postgres@localhost:5432/x'), true);
    assert.equal(isLocalDatabaseUrl('postgresql://u@127.0.0.1/x'), true);
    assert.equal(isLocalDatabaseUrl('postgres://u@[::1]:5432/x'), true);
    assert.equal(isLocalDatabaseUrl('postgres://u@localhost/x?host=/var/run/postgresql'), true);
    assert.equal(isLocalDatabaseUrl('postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/db?sslmode=require'), false);
    assert.equal(isLocalDatabaseUrl('postgres://u@localhost.evil.com/x'), false);
    assert.equal(isLocalDatabaseUrl('postgres://u@localhost/x?host=evil.com'), false);
    assert.equal(isLocalDatabaseUrl('mysql://u@localhost/x'), false);
    assert.equal(isLocalDatabaseUrl(''), false);
    assert.equal(isLocalDatabaseUrl(undefined), false);
  });

  test('applyLocalSchema refuses a hosted URL before connecting', async () => {
    await assert.rejects(
      applyLocalSchema('postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/db', { log: silent }),
      /local-only/,
    );
  });

  test('every SQL block in lib/schema.ts is extracted, none interpolated', () => {
    const blocks = extractSqlBlocks();
    assert.ok(blocks.SCHEMA_SQL.includes('CREATE TABLE IF NOT EXISTS companies'));
    assert.ok(blocks.BOARD_SEED_SQL.includes('Demo Operations Board'));
    for (const sql of Object.values(blocks)) assert.ok(!sql.includes('${'));
  });
});

describe('Oak Office against local Postgres', { skip: !DB_URL && 'OF_TEST_DATABASE_URL not set' }, () => {
  before(async () => {
    assert.ok(isLocalDatabaseUrl(DB_URL), 'OF_TEST_DATABASE_URL must be a local database');
    assert.ok(existsSync(join(APP_DIR, '.next', 'BUILD_ID')), 'No production build found: run `npm run build` before `npm run test:integration`');
    await applyLocalSchema(DB_URL, { reset: true, log: silent });
    server = spawn(process.execPath, [join(APP_DIR, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
      cwd: APP_DIR,
      env: { ...process.env, DATABASE_URL: DB_URL, OFFICE_DEMO_PASSWORD: PASSCODE, DISABLE_DEMO_GATE: 'false', OF_DEMO_SETUP: 'on', SYNC_API_KEY: '', OFFICE_WEBHOOK_DELIVERY: '' },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    server.stderr.on('data', (d) => process.stderr.write(`[next] ${d}`));
    await waitForServer();
  });

  after(() => {
    server?.kill('SIGTERM');
  });

  describe('schema', () => {
    test('re-applying the schema and seed is idempotent', async () => {
      const first = await applyLocalSchema(DB_URL, { log: silent });
      const second = await applyLocalSchema(DB_URL, { log: silent });
      assert.deepEqual(second, first);
      assert.ok(first.companies >= 2 && first.contacts >= 5 && first.deals >= 4);
    });

    test('a fresh, empty database applies cleanly (regression: setval 0 out of range)', async () => {
      // before() already ran applyLocalSchema on a reset schema; reaching
      // here means SCHEMA_SQL succeeded on an empty sync_log.
      const counts = await applyLocalSchema(DB_URL, { log: silent });
      assert.ok(counts.companies >= 2);
    });

    test('sync_log seq keeps counting after re-applying the schema', async () => {
      const client = new pg.Client({ connectionString: DB_URL });
      await client.connect();
      try {
        await client.query(
          "INSERT INTO sync_log (direction, kind, status) VALUES ('in','smoke','received'), ('in','smoke','received')",
        );
        const { rows: [{ max }] } = await client.query('SELECT MAX(seq)::int AS max FROM sync_log');
        await applyLocalSchema(DB_URL, { log: silent });
        const { rows: [{ seq }] } = await client.query(
          "INSERT INTO sync_log (direction, kind, status) VALUES ('in','smoke','received') RETURNING seq::int",
        );
        assert.ok(seq > max, `seq ${seq} did not continue past ${max}`);
        await client.query("DELETE FROM sync_log WHERE kind = 'smoke'");
      } finally {
        await client.end();
      }
    });
  });

  describe('passcode gate', () => {
    test('pages redirect to /unlock without the cookie', async () => {
      const res = await req('/', { auth: false });
      assert.ok([302, 307, 308].includes(res.status), `got ${res.status}`);
      assert.match(res.headers.get('location') ?? '', /\/unlock$/);
    });

    test('APIs also redirect without the cookie', async () => {
      const res = await req('/api/contacts', { auth: false });
      assert.ok([302, 307, 308].includes(res.status), `got ${res.status}`);
    });

    test('wrong passcode is rejected', async () => {
      const { status, body } = await json('/api/office-gate', { method: 'POST', body: { password: 'nope' }, auth: false });
      assert.equal(status, 401);
      assert.equal(body.ok, false);
    });

    test('right passcode sets the of_demo cookie', async () => {
      const res = await req('/api/office-gate', { method: 'POST', body: { password: PASSCODE }, auth: false });
      assert.equal(res.status, 200);
      const set = res.headers.get('set-cookie') ?? '';
      assert.match(set, /of_demo=/);
      assert.match(set, /HttpOnly/i);
      cookie = set.split(';')[0];
    });
  });

  describe('pages render with real data', () => {
    for (const [path, text] of [
      ['/', 'Dashboard'],
      ['/pipeline', 'Pipeline'],
      ['/workspace', 'Workspace'],
      [`/companies/${SEED.company}`, 'Gulf Coast Test Co'],
      [`/contacts/${SEED.contact}`, 'Test Office One'],
    ]) {
      test(`${path} → 200 and shows "${text}"`, async () => {
        const res = await req(path);
        assert.equal(res.status, 200);
        const html = await res.text();
        assert.ok(html.includes(text), `missing "${text}"`);
        assert.ok(!html.includes('Database not configured'));
      });
    }

    test('an unknown company id does not 500', async () => {
      const res = await req('/companies/aaaaaaaa-0000-4000-8000-00000000ffff');
      assert.ok(res.status < 500, `got ${res.status}`);
    });
  });

  describe('demo-setup', () => {
    test('rejects a wrong passcode header', async () => {
      const { status } = await json('/api/demo-setup', { method: 'POST', headers: { 'x-office-passcode': 'nope' } });
      assert.equal(status, 401);
    });

    test('is idempotent on an already-seeded database', async () => {
      const { status, body } = await json('/api/demo-setup', { method: 'POST', headers: { 'x-office-passcode': PASSCODE } });
      assert.equal(status, 200, JSON.stringify(body));
      assert.equal(body.ok, true);
      assert.equal(body.alreadyInitialized, true);
      assert.ok(Number(body.counts.companies) >= 2);
    });
  });

  describe('CRM API round trip', () => {
    let contactId;

    test('lists seeded contacts and companies', async () => {
      const contacts = await json('/api/contacts');
      assert.equal(contacts.status, 200);
      assert.ok(contacts.body.contacts.length >= 5);
      const companies = await json('/api/companies');
      assert.equal(companies.status, 200);
      assert.ok(companies.body.companies.some((c) => c.id === SEED.company));
    });

    test('rejects a contact without a name', async () => {
      const { status, body } = await json('/api/contacts', { method: 'POST', body: { email: 'x@example.com' } });
      assert.equal(status, 400);
      assert.equal(body.error, 'display_name required');
    });

    test('rejects a bad email', async () => {
      const { status } = await json('/api/contacts', { method: 'POST', body: { display_name: 'X', email: 'not-an-email' } });
      assert.equal(status, 400);
    });

    test('creates a contact, writes a webhook outbox row, and reads it back', async () => {
      const { status, body } = await json('/api/contacts', {
        method: 'POST',
        body: { display_name: 'Smoke Test Contact', email: 'smoke@example.com', company_id: SEED.company },
      });
      assert.equal(status, 200, JSON.stringify(body));
      contactId = body.contact.id;
      const got = await json(`/api/contacts/${contactId}`);
      assert.equal(got.status, 200);
      assert.equal(got.body.contact.display_name, 'Smoke Test Contact');

      const client = new pg.Client({ connectionString: DB_URL });
      await client.connect();
      try {
        const { rows } = await client.query(
          "SELECT event FROM webhook_outbox WHERE entity_id = $1 AND event = 'contact.created'",
          [contactId],
        );
        assert.equal(rows.length, 1);
      } finally {
        await client.end();
      }
    });

    test('updates the contact', async () => {
      const { status, body } = await json(`/api/contacts/${contactId}`, { method: 'PATCH', body: { phone: '555-010-9999' } });
      assert.equal(status, 200, JSON.stringify(body));
      assert.equal(body.contact.phone, '555-010-9999');
    });

    test('unknown contact → 404, malformed id → 400', async () => {
      assert.equal((await json('/api/contacts/bbbbbbbb-0000-4000-8000-00000000ffff')).status, 404);
      assert.equal((await json('/api/contacts/not-a-uuid')).status, 400);
    });

    test('moving a deal to lost requires a reason', async () => {
      const bad = await json(`/api/deals/${SEED.deal}`, { method: 'PATCH', body: { stage_key: 'lost' } });
      assert.equal(bad.status, 400);
      const unknown = await json(`/api/deals/${SEED.deal}`, { method: 'PATCH', body: { stage_key: 'not-a-stage' } });
      assert.equal(unknown.status, 400);
      const ok = await json(`/api/deals/${SEED.deal}`, { method: 'PATCH', body: { stage_key: 'lost', lost_reason: 'Went with a cheaper bid' } });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      const back = await json(`/api/deals/${SEED.deal}`, { method: 'PATCH', body: { stage_key: 'proposal' } });
      assert.equal(back.status, 200, JSON.stringify(back.body));
    });
  });

  describe('malformed ids never 500', () => {
    for (const [method, path] of [
      ['GET', '/api/contacts/not-a-uuid'],
      ['GET', '/api/companies/not-a-uuid'],
      ['PATCH', '/api/deals/not-a-uuid'],
      ['GET', '/api/tickets/not-a-uuid'],
      ['GET', '/api/boards/not-a-uuid'],
      ['GET', '/api/sequences/not-a-uuid'],
      ['GET', '/api/enrollments/not-a-uuid'],
      ['GET', '/api/intake-forms/not-a-uuid'],
      ['GET', '/api/campaigns/not-a-uuid/attribution'],
      ['GET', '/api/activities/not-a-uuid'],
    ]) {
      test(`${method} ${path}`, async () => {
        const res = await req(path, { method, body: method === 'PATCH' ? {} : undefined });
        assert.ok([400, 404, 405].includes(res.status), `got ${res.status}`);
      });
    }
  });

  describe('dashboard summary API', () => {
    test('returns KPI data', async () => {
      const { status, body } = await json('/api/dashboard/summary');
      assert.equal(status, 200, JSON.stringify(body).slice(0, 200));
    });
  });
});
