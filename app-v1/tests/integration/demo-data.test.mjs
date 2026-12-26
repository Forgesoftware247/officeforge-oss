// Applies the demo dataset to the local test database (after smoke.test.mjs,
// which resets it). Skipped without OF_TEST_DATABASE_URL.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { applyLocalSchema } from '../../scripts/local-db.mjs';
import { applyDemoData, buildDemoData } from '../../scripts/demo-data.mjs';

const DB_URL = process.env.OF_TEST_DATABASE_URL?.trim();

describe('demo dataset on local Postgres', { skip: !DB_URL && 'OF_TEST_DATABASE_URL not set' }, () => {
  test('loads, is idempotent, and removes only its own rows', async () => {
    const base = await applyLocalSchema(DB_URL, { log: () => {} });
    const expected = buildDemoData();
    const first = await applyDemoData(DB_URL);
    for (const k of Object.keys(expected)) assert.equal(first[k], expected[k].length, k);
    const second = await applyDemoData(DB_URL);
    for (const v of Object.values(second)) assert.equal(v, 0);

    const client = new pg.Client({ connectionString: DB_URL });
    await client.connect();
    try {
      const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM companies');
      assert.equal(n, base.companies + expected.companies.length);
    } finally {
      await client.end();
    }

    await applyDemoData(DB_URL, { remove: true });
    const after = await applyLocalSchema(DB_URL, { log: () => {} });
    assert.deepEqual(after, base, 'original seed untouched after --remove');
  });
});
