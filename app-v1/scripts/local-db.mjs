#!/usr/bin/env node
// Local-only Oak Office database setup: applies the canonical schema and
// fake demo seed from lib/schema.ts to a LOCAL Postgres database.
//
//   DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:local
//   npm run db:local -- --reset     # drop + recreate the public schema first
//
// Safety: refuses to run unless the DATABASE_URL host is localhost,
// 127.0.0.1, ::1, or a unix socket path. It never prints the URL or any
// password. Hosted databases (Neon, Vercel) are set up only through the
// gated /api/demo-setup route with the owner's OK, never with this script.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const SCHEMA_FILE = join(here, '..', 'lib', 'schema.ts');

// Same order as app/api/demo-setup/route.ts, except SEED_SQL runs before
// the board/ticket/sequence/marketing/activity seeds so a fresh database
// always has the companies/contacts/deals those rows reference.
export const APPLY_ORDER = [
  'SCHEMA_SQL',
  'DEAL_STAGES_SQL',
  'SEED_SQL',
  'BOARD_SEED_SQL',
  'TICKET_STAGES_SQL',
  'TICKET_SEED_SQL',
  'SEQUENCE_SEED_SQL',
  'MARKETING_SEED_SQL',
  'ACTIVITY_SEED_SQL',
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isLocalDatabaseUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return false;
  const socketHost = url.searchParams.get('host');
  if (socketHost) return socketHost.startsWith('/') && (url.hostname === '' || LOCAL_HOSTS.has(url.hostname));
  return LOCAL_HOSTS.has(url.hostname);
}

// Pull every `export const NAME = \`...\`;` SQL block out of schema.ts.
// Anchored on the export keyword so BOARD_SEED_SQL never matches SEED_SQL.
export function extractSqlBlocks(source = readFileSync(SCHEMA_FILE, 'utf8')) {
  const blocks = {};
  const re = /export const ([A-Z_]+_SQL)\s*=\s*`([\s\S]*?)`;/g;
  let m;
  while ((m = re.exec(source))) {
    if (m[2].includes('${')) throw new Error(`${m[1]} uses template interpolation; local-db cannot apply it`);
    blocks[m[1]] = m[2];
  }
  for (const name of APPLY_ORDER) {
    if (!(name in blocks)) throw new Error(`${name} not found in lib/schema.ts`);
  }
  return blocks;
}

export async function applyLocalSchema(databaseUrl, { reset = false, log = console.log } = {}) {
  if (!isLocalDatabaseUrl(databaseUrl)) {
    throw new Error('Refusing to run: DATABASE_URL must point at localhost, 127.0.0.1, ::1, or a unix socket. This script is local-only.');
  }
  const blocks = extractSqlBlocks();
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    if (reset) {
      await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
      log('reset: public schema recreated');
    }
    for (const name of APPLY_ORDER) {
      await client.query(blocks[name]);
      log(`applied ${name}`);
    }
    const { rows } = await client.query(
      `SELECT (SELECT count(*)::int FROM companies) AS companies,
              (SELECT count(*)::int FROM contacts) AS contacts,
              (SELECT count(*)::int FROM deals) AS deals,
              (SELECT count(*)::int FROM tickets) AS tickets,
              (SELECT count(*)::int FROM activities) AS activities`,
    );
    return rows[0];
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error('Set DATABASE_URL to a local Postgres database, e.g. postgres://postgres@localhost:5432/officeforge_dev');
    process.exit(1);
  }
  applyLocalSchema(url, { reset: process.argv.includes('--reset') })
    .then((counts) => console.log('officeforge local db ready', JSON.stringify(counts)))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
