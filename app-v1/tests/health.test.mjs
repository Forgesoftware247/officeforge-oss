// /api/health builds a read-only report. A missing table is degraded, not a 500.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appCommit, appVersion } from '../lib/app-release.mjs';
import { HEALTH_OBJECT_SQL, REQUIRED_DB_OBJECTS, buildHealthReport } from '../lib/health.mjs';

const root = new URL('../', import.meta.url).pathname;
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const names = REQUIRED_DB_OBJECTS.map((obj) => obj.name);

test('the catalog query is a select and does not call functions or read office rows', () => {
  assert.match(HEALTH_OBJECT_SQL, /^\s*select\b/i);
  assert.match(HEALTH_OBJECT_SQL, /pg_catalog\.pg_class/);
  assert.match(HEALTH_OBJECT_SQL, /pg_catalog\.pg_namespace/);
  assert.match(HEALTH_OBJECT_SQL, /relkind = 'r'/);
  assert.match(HEALTH_OBJECT_SQL, /\$1::text\[\]/);
  assert.doesNotMatch(HEALTH_OBJECT_SQL, /\b(insert|update|delete|call|grant|revoke|nextval|setval|gen_random_uuid)\b/i);
  assert.doesNotMatch(HEALTH_OBJECT_SQL, /\b(to_regclass|pg_get_function_identity_arguments)\b/i);
  for (const name of ['companies', 'contacts', 'deals', 'deal_stages', 'activities']) {
    assert.ok(names.includes(name), name);
    assert.doesNotMatch(HEALTH_OBJECT_SQL, new RegExp(`\\bfrom\\s+${name}\\b`, 'i'));
  }
});

test('every required table present is healthy', () => {
  const report = buildHealthReport({
    version: '0.1.0',
    commit: 'abc1234def56',
    database: 'ok',
    present: names,
  });
  assert.equal(report.ok, true);
  assert.equal(report.degraded, false);
  assert.equal(report.database, 'ok');
  assert.equal(report.version, '0.1.0');
  assert.equal(report.commit, 'abc1234def56');
  for (const name of names) assert.equal(report.objects[name], true, name);
  assert.deepEqual(Object.keys(report).sort(), ['commit', 'database', 'degraded', 'objects', 'ok', 'version']);
});

test('a missing deals table is degraded and still a complete report', () => {
  const report = buildHealthReport({
    version: '0.1.0',
    commit: null,
    database: 'ok',
    present: names.filter((name) => name !== 'deals'),
  });
  assert.equal(report.ok, false);
  assert.equal(report.degraded, true);
  assert.equal(report.database, 'ok');
  assert.equal(report.objects.deals, false);
  assert.equal(report.objects.contacts, true);
  assert.equal(report.objects.activities, true);
  const dumped = JSON.stringify(report);
  assert.doesNotMatch(dumped, /postgres(ql)?:|password|secret|DATABASE_URL|sk_live|sk_test/i);
});

test('a down database does not pretend the tables were checked', () => {
  const report = buildHealthReport({
    version: '0.1.0',
    commit: null,
    database: 'unavailable',
    present: names,
  });
  assert.equal(report.ok, false);
  assert.equal(report.degraded, true);
  assert.equal(report.database, 'unavailable');
  for (const name of names) assert.equal(report.objects[name], false, name);
});

test('version comes from package.json and a commit is hex or null', () => {
  assert.equal(appVersion(), '0.1.0');
  assert.equal(appVersion(() => '{"version":"nope"}'), '0.0.0');
  assert.equal(appVersion(() => '{'), '0.0.0');
  const full = 'a'.repeat(40);
  assert.equal(appCommit({ VERCEL_GIT_COMMIT_SHA: full }), full.slice(0, 12));
  assert.equal(appCommit({ VERCEL_GIT_COMMIT_SHA: 'ABC1234' }), 'abc1234');
  assert.equal(appCommit({}), null);
  assert.equal(appCommit({ VERCEL_GIT_COMMIT_SHA: 'postgres://user:pass@db/app' }), null);
  assert.equal(appCommit({ VERCEL_GIT_COMMIT_SHA: 'not a sha' }), null);
});

test('the health route always answers 200 from a read-only transaction and skips the pool when unset', () => {
  const route = read('app/api/health/route.ts');
  const db = read('lib/db.ts');
  const middleware = read('middleware.ts');
  const get = route.slice(route.indexOf('export async function GET'));
  const configuredAt = get.indexOf('isDatabaseConfigured()');
  const readAt = get.indexOf('withReadOnly');
  assert.ok(configuredAt >= 0 && readAt > configuredAt, 'unset DATABASE_URL returns before opening a connection');
  assert.match(route, /HEALTH_OBJECT_SQL/);
  assert.match(route, /status: 200/g);
  assert.equal((route.match(/status: 200/g) ?? []).length, 3);
  assert.doesNotMatch(route, /status:\s*500/);
  assert.match(db, /BEGIN READ ONLY/);
  assert.match(middleware, /\/api\/health/);
  assert.doesNotMatch(get, /process\.env\.DATABASE_URL|connectionString/);
  assert.doesNotMatch(HEALTH_OBJECT_SQL, /deal_stage_events/);
});
