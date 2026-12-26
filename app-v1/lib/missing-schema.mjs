// OF-BG-1: tell "the Oak Office tables have not been
// created yet" apart from every other database failure. Pure and
// dependency-free so it is unit-tested directly (tests/missing-schema.test.mjs).
//
// Only Postgres SQLSTATE 42P01 (undefined_table, "relation ... does not
// exist") counts. Connection, auth, timeout, syntax, and any other error are
// NOT matched and keep surfacing through the route error boundary, so a real
// outage is never hidden behind the setup screen.
export const UNDEFINED_TABLE = '42P01';

export function isMissingTableError(error) {
  // pg puts the SQLSTATE on `code`; follow a short `cause` chain in case a
  // caller wrapped the driver error. Bounded so a cyclic cause cannot loop.
  let e = error;
  for (let depth = 0; depth < 5 && e && typeof e === 'object'; depth += 1) {
    if (e.code === UNDEFINED_TABLE) return true;
    e = e.cause;
  }
  return false;
}

// Runs a page's data loader. A missing-table error becomes
// { ok: false, setupRequired: true } so the page can render the setup
// state; any other error is rethrown unchanged.
export async function loadOrSetupRequired(loader) {
  try {
    return { ok: true, value: await loader() };
  } catch (error) {
    if (isMissingTableError(error)) return { ok: false, setupRequired: true };
    throw error;
  }
}
