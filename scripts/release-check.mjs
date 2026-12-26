#!/usr/bin/env node
// Release inventory for a flags-off ship of Oak Office.
//
// Lists every FF_* flag and every other env var the app (and the operator
// scripts) actually read, whether it is required, and the draft deal-stage
// history migration from PR #18. Exits 1 when code reads a name that
// app-v1/.env.example does not document with an "# @env" line, when a
// feature flag is marked required, or when that draft migration has landed
// on this branch.
//
//   cd app-v1 && npm run release:check
//
// Does not connect to a database, does not read secret values, and does not
// apply migrations. The draft file stays on feat/deal-stage-history.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_LINE = /^# @env ([A-Z][A-Z0-9_]+) (required|optional) - (.+)$/;
const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.mjs']);

/** App code plus the operator scripts that read deploy env vars. Tests are
 *  excluded: they read OF_TEST_* names that are not production settings. */
const SCAN_DIRS = ['app-v1/app', 'app-v1/lib', 'app-v1/components', 'app-v1/scripts'];
const SCAN_FILES = ['app-v1/middleware.ts', 'scripts/read-my-tasks-state.mjs'];

/** PR #18. Not on this branch. The check fails if the migration is copied
 *  into the schema or committed here, so a flags-off ship cannot apply it. */
export const DRAFT_HISTORY = {
  flag: 'FF_DEAL_HISTORY',
  pr: 18,
  branch: 'feat/deal-stage-history',
  file: 'migrations/draft/0001_deal_stage_events.sql',
  marker: 'deal_stage_events',
  status: 'not on this branch — not applied',
};

/** Names read from one source string. Comments are left in: a mention in
 *  code still has to be documented. */
export function readsInSource(text) {
  const names = new Set();
  const patterns = [
    /\bprocess\.env\??\.([A-Z][A-Z0-9_]+)/g,
    /\bprocess\.env\??\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\]/g,
    /\benv\??\.([A-Z][A-Z0-9_]+)/g,
    /\benv\??\[\s*['"]([A-Z][A-Z0-9_]+)['"]\s*\]/g,
    /\b(?:present|truthy)\(\s*env\s*,\s*['"]([A-Z][A-Z0-9_]+)['"]/g,
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) names.add(m[1]);
  }
  return names;
}

export function parseCatalog(text) {
  /** @type {Map<string, { required: boolean, description: string, line: number }>} */
  const catalog = new Map();
  const errors = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('# @env ')) continue;
    const m = ENV_LINE.exec(line);
    if (!m) {
      errors.push(`app-v1/.env.example:${i + 1}: @env line must be "# @env NAME required|optional - description"`);
      continue;
    }
    const name = m[1];
    if (catalog.has(name)) errors.push(`app-v1/.env.example:${i + 1}: ${name} is documented twice`);
    catalog.set(name, { required: m[2] === 'required', description: m[3].trim(), line: i + 1 });
  }
  return { catalog, errors };
}

function walk(dir, out) {
  let entries;
  try { entries = readdirSync(dir); } catch { return; }
  for (const name of entries) {
    if (name === 'node_modules' || name === '.next' || name === 'tests' || name.startsWith('.')) continue;
    const p = join(dir, name);
    let st;
    try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out);
    else if (SOURCE_EXT.has(name.slice(name.lastIndexOf('.')))) out.push(p);
  }
}

export function collectReads(root = ROOT) {
  /** @type {Map<string, string[]>} */
  const where = new Map();
  const files = [];
  for (const dir of SCAN_DIRS) walk(join(root, dir), files);
  for (const file of SCAN_FILES) files.push(join(root, file));
  for (const file of files) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    const rel = relative(root, file);
    for (const name of readsInSource(text)) {
      const list = where.get(name) ?? [];
      if (!list.includes(rel)) list.push(rel);
      where.set(name, list);
    }
  }
  return where;
}

export function missingNames(where, catalog) {
  return [...where.keys()].filter((name) => !catalog.has(name)).sort();
}

/** True when the draft stage-history migration has been copied onto this branch. */
export function draftHistoryStatus(root = ROOT) {
  let schema = '';
  try { schema = readFileSync(join(root, 'app-v1', 'lib', 'schema.ts'), 'utf8'); } catch { schema = ''; }
  let filePresent = false;
  try { filePresent = statSync(join(root, DRAFT_HISTORY.file)).isFile(); } catch { filePresent = false; }
  return {
    leaked: schema.includes(DRAFT_HISTORY.marker),
    filePresent,
    status: DRAFT_HISTORY.status,
  };
}

function pad(name, width) {
  return name.length >= width ? `${name}  ` : name + ' '.repeat(width - name.length + 2);
}

function printGroup(title, names, where, catalog) {
  console.log(`\n${title}`);
  if (names.length === 0) { console.log('  (none)'); return; }
  for (const name of names) {
    const row = catalog.get(name);
    const req = row?.required ? 'required' : 'optional';
    const files = (where.get(name) ?? []).slice(0, 3).join(', ');
    console.log(`  ${pad(name, 32)}${pad(req, 10)}${files}`);
    if (row?.description) console.log(`    ${row.description}`);
  }
}

/** Run the check. Returns a process exit code. Prints the inventory. */
export function runReleaseCheck(root = ROOT) {
  const catalogText = readFileSync(join(root, 'app-v1', '.env.example'), 'utf8');
  const { catalog, errors } = parseCatalog(catalogText);
  const where = collectReads(root);
  const missing = missingNames(where, catalog);
  const names = [...where.keys()].sort();
  const flags = names.filter((n) => n.startsWith('FF_'));
  const rest = names.filter((n) => !n.startsWith('FF_'));
  const draft = draftHistoryStatus(root);

  console.log('Oak Office release check');
  console.log('Flags and env vars below are what the code reads. required = a flags-off production process cannot boot without it. Unset is the safe value for every flag.');
  printGroup('Feature flags (FF_*)', flags, where, catalog);
  printGroup('Other environment variables', rest, where, catalog);
  console.log('\nDraft migration (not part of this ship)');
  console.log(`  ${pad(`${DRAFT_HISTORY.flag} (PR #${DRAFT_HISTORY.pr}, ${DRAFT_HISTORY.branch})`, 56)}${draft.status}`);
  console.log(`  ${pad(DRAFT_HISTORY.file, 56)}${draft.filePresent ? 'PRESENT — must not ship on this branch' : 'absent, as expected'}`);

  const requiredFlags = flags.filter((n) => catalog.get(n)?.required);
  console.log(`\n${flags.length} flag(s), ${requiredFlags.length} required; ${rest.length} other env var(s), ${rest.filter((n) => catalog.get(n)?.required).length} required.`);

  if (!catalog.get('DATABASE_URL')?.required) {
    errors.push('DATABASE_URL must be documented as required');
  }
  if (requiredFlags.length) {
    errors.push(`a feature flag cannot be required for a flags-off ship: ${requiredFlags.join(', ')}`);
  }
  if (draft.leaked) {
    errors.push(`app-v1/lib/schema.ts mentions ${DRAFT_HISTORY.marker}. That migration belongs on PR #${DRAFT_HISTORY.pr}, not on a flags-off ship.`);
  }
  if (draft.filePresent) {
    errors.push(`${DRAFT_HISTORY.file} is on this branch. Leave it on ${DRAFT_HISTORY.branch}.`);
  }

  if (errors.length || missing.length) {
    for (const e of errors) console.error(`FAIL: ${e}`);
    for (const name of missing) {
      const files = (where.get(name) ?? []).join(', ');
      console.error(`FAIL: code reads env var not documented: ${name} (${files})`);
    }
    console.error('Document it in app-v1/.env.example as: # @env NAME required|optional - what it does');
    return 1;
  }
  console.log('release check ok');
  return 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) process.exit(runReleaseCheck());
