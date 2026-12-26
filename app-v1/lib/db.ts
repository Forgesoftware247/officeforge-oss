// Oak Office O1 data layer — intentionally simple.
// Direct pg Pool queries (no RLS role apparatus yet). The hardened RLS model
// from Field Oak ports over in a later hardening slice once the data model
// settles. Demo only: fake data + passcode gate, never production auth.
import 'server-only';
import { Pool, type PoolClient } from 'pg';

export class DatabaseNotConfiguredError extends Error {
  constructor(message = 'Oak Office has no database configured. Set DATABASE_URL on the Vercel project (Production and Preview) to a Neon pooled connection string, then redeploy the preview.') {
    super(message);
    this.name = 'DatabaseNotConfiguredError';
  }
}

export function isDatabaseConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.DATABASE_URL && env.DATABASE_URL.trim());
}

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) throw new DatabaseNotConfiguredError();
  return url;
}


let pool: Pool | null = null;
function getPool(): Pool {
  if (!pool) pool = new Pool({ connectionString: requireDatabaseUrl() });
  return pool;
}


export async function q<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const client = await getPool().connect();
  try {
    const res = await client.query(text, params as never[]);
    return res.rows as T[];
  } finally {
    client.release();
  }
}

export async function qOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

// Row-count variant for statements where "how many rows changed" is the
// answer (e.g. sync matching: 1 row updated = matched, 0 = stale mapping).
// q()/qOne() signatures are unchanged.
export async function qRowCount(text: string, params: unknown[] = []): Promise<number> {
  const client = await getPool().connect();
  try {
    const res = await client.query(text, params as never[]);
    return res.rowCount ?? 0;
  } finally {
    client.release();
  }
}

// Transaction helper, same shape as q(): the callback receives a tx-scoped
// query function and its statements commit or roll back together. Used
// where a multi-statement write must be atomic (e.g. board + columns).
export async function withTx<T>(
  fn: (txq: <U = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<U[]>) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const txq = async <U>(text: string, params: unknown[] = []): Promise<U[]> => {
      const res = await client.query(text, params as never[]);
      return res.rows as U[];
    };
    const result = await fn(txq);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

// Catalog reads for /api/health. READ ONLY so a check cannot insert, update,
// or call a function that changes data. No user context: this is a catalog
// lookup, not office records.
export async function withReadOnly<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN READ ONLY');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch { /* already rolled back */ }
    throw e;
  } finally {
    client.release();
  }
}
