// OF-BG-1 regression guard: when the Oak Office tables are
// missing (Postgres 42P01), Dashboard, Pipeline, and Workspace show the setup
// state instead of "SERVER ERROR"; every other error still surfaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { isMissingTableError, loadOrSetupRequired, UNDEFINED_TABLE } from '../lib/missing-schema.mjs';

const ROOT = new URL('..', import.meta.url).pathname;

// Shaped like the error pg raises for a missing relation.
function pgError(message, code) {
  return Object.assign(new Error(message), { name: 'error', code, severity: 'ERROR' });
}
const missingTable = (rel) => pgError(`relation "${rel}" does not exist`, '42P01');

test('42P01 undefined_table is recognised, including when wrapped', () => {
  assert.equal(UNDEFINED_TABLE, '42P01');
  assert.equal(isMissingTableError(missingTable('companies')), true);
  assert.equal(isMissingTableError(new Error('loader failed', { cause: missingTable('deals') })), true);
});

test('other errors are not treated as missing tables', () => {
  const others = [
    pgError('syntax error at or near "SELEC"', '42601'),
    pgError('column "nope" does not exist', '42703'),
    pgError('password authentication failed for user "x"', '28P01'),
    pgError('connect ECONNREFUSED 127.0.0.1:5432', 'ECONNREFUSED'),
    new Error('relation "companies" does not exist'), // message alone is not enough
    new Error('Connection terminated unexpectedly'),
    undefined, null, 'boom',
  ];
  for (const e of others) assert.equal(isMissingTableError(e), false, String(e?.message ?? e));
  const cyclic = new Error('loop'); cyclic.cause = cyclic;
  assert.equal(isMissingTableError(cyclic), false);
});

// Each page's loader hits a different table first when the schema is absent.
const PAGES = [
  { page: 'Dashboard (/)', firstTable: 'deal_stages' },
  { page: 'Pipeline', firstTable: 'companies' },
  { page: 'Workspace', firstTable: 'companies' },
];

for (const { page, firstTable } of PAGES) {
  test(`${page}: a missing table maps to the setup-required state`, async () => {
    const result = await loadOrSetupRequired(async () => { throw missingTable(firstTable); });
    assert.deepEqual(result, { ok: false, setupRequired: true });
  });

  test(`${page}: a syntax error still surfaces as a real error`, async () => {
    const err = pgError('syntax error at or near "FORM"', '42601');
    await assert.rejects(loadOrSetupRequired(async () => { throw err; }), (e) => e === err);
  });
}

test('loaded data passes through untouched', async () => {
  const value = { companies: [], stages: [{ key: 'new' }], deals: [] };
  assert.deepEqual(await loadOrSetupRequired(async () => value), { ok: true, value });
});

test('a real pg connection failure is rethrown, not swallowed', async () => {
  // Port 1 on loopback: nothing listens, so pg fails to connect. No database
  // is touched and no connection string is read from the environment.
  const client = new pg.Client({ host: '127.0.0.1', port: 1, user: 'x', database: 'x', connectionTimeoutMillis: 2000 });
  await assert.rejects(
    loadOrSetupRequired(() => client.connect()),
    (e) => !isMissingTableError(e),
  );
  await client.end().catch(() => {});
});

test('Dashboard, Pipeline, and Workspace route their data loads through the guard', () => {
  for (const [file, what] of [
    ['app/page.tsx', 'the dashboard'],
    ['app/pipeline/page.tsx', 'the pipeline'],
    ['app/workspace/page.tsx', 'the workspace'],
  ]) {
    const src = readFileSync(join(ROOT, file), 'utf8');
    assert.match(src, /loadOrSetupRequired\(/, file);
    assert.ok(src.includes(`<SchemaNotInitialized what="${what}" />`), file);
  }
  // Dashboard: the summary query runs only inside the guard.
  const dash = readFileSync(join(ROOT, 'app/page.tsx'), 'utf8');
  assert.doesNotMatch(dash, /await getDashboardSummary\(\)/);
  // Pipeline/Workspace: no query runs in the exported page before the guard.
  for (const file of ['app/pipeline/page.tsx', 'app/workspace/page.tsx']) {
    const src = readFileSync(join(ROOT, file), 'utf8');
    const start = src.indexOf('export default async function');
    const guard = src.indexOf('loadOrSetupRequired(', start);
    assert.ok(guard > start, file);
    assert.doesNotMatch(src.slice(start, guard), /await q</, file);
  }
});

test('setup state copy points to /setup and never offers to write', () => {
  const src = readFileSync(join(ROOT, 'components/StateViews.tsx'), 'utf8');
  const block = src.slice(src.indexOf('export function SchemaNotInitialized'));
  assert.match(block, /href="\/setup"/);
  assert.doesNotMatch(block, /SERVER ERROR|demo-setup|<form|<button/);
});
