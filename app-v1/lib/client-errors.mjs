// OF_CLIENT_ERRORS. Off unless the value is exactly "on" (any case, surrounding space ignored).
// Server-only decision: the client component does not read this flag.

export function clientErrorsEnabled(env = process.env) {
  return String(env.OF_CLIENT_ERRORS ?? '').trim().toLowerCase() === 'on';
}
