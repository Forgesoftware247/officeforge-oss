import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isFollowUpsEnabled } from '../lib/follow-ups.mjs';
import {
  DRAFT_HISTORY,
  collectReads,
  draftHistoryStatus,
  missingNames,
  parseCatalog,
  readsInSource,
  runReleaseCheck,
} from '../../scripts/release-check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXAMPLE = join(ROOT, 'app-v1', '.env.example');

test('reads process.env, env.NAME, and setup-checklist helpers', () => {
  const names = readsInSource(`
    const a = process.env.DATABASE_URL;
    const b = process.env['OFFICE_DEMO_PASSWORD'];
    const c = env.FF_FOLLOW_UPS;
    const d = present(env, 'SYNC_API_KEY');
    // a comment that mentions process.env.FF_THEME still counts
  `);
  assert.deepEqual([...names].sort(), ['DATABASE_URL', 'FF_FOLLOW_UPS', 'FF_THEME', 'OFFICE_DEMO_PASSWORD', 'SYNC_API_KEY']);
});

test('catalog lines are strict and unique', () => {
  const ok = parseCatalog('# @env DATABASE_URL required - the office database\n# @env FF_FOLLOW_UPS optional - the queue\n');
  assert.equal(ok.errors.length, 0);
  assert.equal(ok.catalog.get('DATABASE_URL').required, true);
  assert.equal(ok.catalog.get('FF_FOLLOW_UPS').required, false);
  const bad = parseCatalog('# @env NOT A LINE\n# @env DATABASE_URL required - one\n# @env DATABASE_URL optional - two\n');
  assert.equal(bad.errors.length, 2);
});

test('a name the code reads but the catalog omits is reported', () => {
  const where = new Map([['FF_NEW_THING', ['app-v1/lib/example.ts']]]);
  const { catalog } = parseCatalog('# @env DATABASE_URL required - db\n');
  assert.deepEqual(missingNames(where, catalog), ['FF_NEW_THING']);
});

test('this branch documents every env var it reads, and no flag is required', () => {
  const { catalog, errors } = parseCatalog(readFileSync(EXAMPLE, 'utf8'));
  assert.deepEqual(errors, []);
  const where = collectReads(ROOT);
  assert.deepEqual(missingNames(where, catalog), []);
  assert.equal(catalog.get('DATABASE_URL').required, true);
  assert.equal(catalog.get('OFFICE_DEMO_PASSWORD').required, true);
  assert.ok(where.has('FF_FOLLOW_UPS'));
  assert.equal(catalog.get('FF_FOLLOW_UPS').required, false);
  assert.equal(catalog.get('FF_THEME').required, false);
  assert.equal(catalog.get('FF_THEME_MODE').required, false);
  assert.ok(where.has('OF_CLIENT_ERRORS'));
  assert.equal(catalog.get('OF_CLIENT_ERRORS').required, false);
  assert.ok(where.has('VERCEL_GIT_COMMIT_SHA'));
  assert.equal(catalog.get('VERCEL_GIT_COMMIT_SHA').required, false);
  for (const name of where.keys()) {
    if (name.startsWith('FF_')) assert.equal(catalog.get(name).required, false, name);
  }
});

test('flag defaults stay off or at the documented cosmetic default', () => {
  assert.equal(isFollowUpsEnabled({}), false);
  assert.equal(isFollowUpsEnabled({ FF_FOLLOW_UPS: '' }), false);
  assert.equal(isFollowUpsEnabled({ FF_FOLLOW_UPS: 'on' }), true);
  const theme = readFileSync(join(ROOT, 'app-v1', 'lib', 'theme.ts'), 'utf8');
  assert.match(theme, /DEFAULT_THEME: ThemeName = 'navy'/);
  assert.match(theme, /export function themeName\(v = process\.env\.FF_THEME\)/);
  assert.match(theme, /: DEFAULT_THEME;/);
  assert.match(theme, /export function themeMode\(v = process\.env\.FF_THEME_MODE\)/);
  assert.match(theme, /: 'light';/);
});

test('the deal-stage history migration from PR #18 is not on this branch', () => {
  const draft = draftHistoryStatus(ROOT);
  assert.equal(draft.leaked, false);
  assert.equal(draft.filePresent, false);
  assert.equal(draft.status, DRAFT_HISTORY.status);
  assert.equal(DRAFT_HISTORY.pr, 18);
  assert.equal(DRAFT_HISTORY.branch, 'feat/deal-stage-history');
});

test('the release check passes on this tree', () => {
  assert.equal(runReleaseCheck(ROOT), 0);
});
