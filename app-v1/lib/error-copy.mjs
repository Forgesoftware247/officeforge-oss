// Plain-language copy for the route error boundary. Pure and dependency-free
// so it is unit-tested directly (tests/error-copy.test.mjs). It inspects the
// error only to pick a category; it never returns any part of the message.
const DB_PATTERNS = [
  /ECONNREFUSED/i, /ETIMEDOUT/i, /ENOTFOUND/i, /connection terminated/i,
  /timeout exceeded when trying to connect/i, /too many clients/i,
  /database_not_configured/i, /DatabaseNotConfiguredError/,
];

export function describeError(error) {
  const text = `${error?.name ?? ''} ${error?.message ?? ''}`;
  if (DB_PATTERNS.some((re) => re.test(text))) {
    return {
      kicker: 'DATABASE UNREACHABLE',
      title: "Can't reach the office database",
      body: 'Oak Office is up, but the database did not answer. Try again in a few seconds; if it keeps happening, the database may be paused or not configured yet.',
    };
  }
  // In production Next strips server-component error messages and sends
  // only an opaque digest, so a digest means "the server failed while
  // loading records". For Oak Office that is almost always the database.
  if (error && typeof error === 'object' && typeof error.digest === 'string' && error.digest) {
    return {
      kicker: 'SERVER ERROR',
      title: "Couldn't load this page's records",
      body: 'The server hit a problem while loading data. Most often the database is paused, unreachable, or not set up yet. Try again in a few seconds.',
    };
  }
  return {
    kicker: 'SOMETHING WENT WRONG',
    title: "This page didn't load",
    body: 'Try loading this page again, or head back to the dashboard. If this happened after saving, check the record before saving it again.',
  };
}
