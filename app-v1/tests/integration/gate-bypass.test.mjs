// Demo-gate bypass: with DISABLE_DEMO_GATE unset, Oak Office opens with no
// unlock prompt. Local Postgres only. Requires a prior `npm run build`.
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { applyLocalSchema, isLocalDatabaseUrl } from '../../scripts/local-db.mjs';

const DB_URL = process.env.OF_TEST_DATABASE_URL?.trim();
const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = Number(process.env.OF_BYPASS_PORT || 3312);
const BASE = `http://127.0.0.1:${PORT}`;
const PASSCODE = randomBytes(12).toString('hex');

let server;

async function waitForServer(timeoutMs = 60_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    try {
      const res = await fetch(`${BASE}/`, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('next start did not come up in time');
}

function req(path, { method = 'GET', body, headers = {} } = {}) {
  return fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('demo gate bypass against local Postgres', { skip: !DB_URL && 'OF_TEST_DATABASE_URL not set' }, () => {
  before(async () => {
    assert.ok(isLocalDatabaseUrl(DB_URL), 'OF_TEST_DATABASE_URL must be a local database');
    assert.ok(existsSync(join(APP_DIR, '.next', 'BUILD_ID')), 'No production build found: run `npm run build` before `npm run test:integration`');
    await applyLocalSchema(DB_URL, { reset: true, log: () => {} });
    const env = {
      ...process.env,
      DATABASE_URL: DB_URL,
      OFFICE_DEMO_PASSWORD: PASSCODE,
      OF_DEMO_SETUP: '',
      SYNC_API_KEY: '',
      OFFICE_WEBHOOK_DELIVERY: '',
    };
    delete env.DISABLE_DEMO_GATE;
    server = spawn(process.execPath, [join(APP_DIR, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
      cwd: APP_DIR,
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    server.stderr.on('data', (d) => process.stderr.write(`[next-bypass] ${d}`));
    await waitForServer();
  });

  after(() => {
    server?.kill('SIGTERM');
  });

  test('GET / lands in the app with no unlock redirect', async () => {
    const res = await req('/');
    assert.equal(res.status, 200, `got ${res.status} location=${res.headers.get('location')}`);
    const html = await res.text();
    assert.equal(html.includes('Unlock demo'), false);
    assert.match(html, /Dashboard|Oak Office|OAK/);
  });

  test('GET /unlock redirects into the app instead of showing the passcode form', async () => {
    const res = await req('/unlock');
    assert.ok([302, 307, 308].includes(res.status), `got ${res.status}`);
    assert.match(res.headers.get('location') ?? '', /\/$/);
  });

  for (const path of ['/tasks', '/tasks/crew', '/tasks/other', '/pipeline', '/workspace', '/setup', '/search']) {
    test(`${path} opens without a cookie and without 401`, async () => {
      const res = await req(path);
      assert.equal(res.status, 200, `${path} → ${res.status} location=${res.headers.get('location')}`);
      const html = await res.text();
      assert.equal(html.includes('Unlock demo'), false, path);
      assert.equal(/\/unlock/.test(res.headers.get('location') ?? ''), false, path);
    });
  }

  test('API routes answer without a cookie and without 401', async () => {
    for (const path of ['/api/contacts', '/api/companies', '/api/deals', '/api/dashboard/summary', '/api/search?q=test', '/api/my-tasks/state']) {
      const res = await req(path);
      assert.notEqual(res.status, 401, `${path} → 401`);
      assert.equal([302, 307, 308].includes(res.status), false, `${path} redirected to ${res.headers.get('location')}`);
      assert.ok(res.status < 500, `${path} → ${res.status}`);
    }
  });

  test('CSV export downloads without a cookie', async () => {
    const res = await req('/api/export/contacts');
    assert.equal(res.status, 200, `got ${res.status}`);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
    const csv = await res.text();
    assert.ok(csv.length > 0);
  });

  test('the real unlock API is still present', async () => {
    const res = await req('/api/office-gate', { method: 'POST', body: { password: 'nope' } });
    assert.equal(res.status, 401);
  });
});
