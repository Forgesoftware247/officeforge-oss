// Postgres rejects a NUL byte in text (error 22021) and the route used
// to surface that as a 500. Reject it as a 400 instead.

export function rejectNul(raw, label) {
  if (typeof raw !== 'string' || !raw.includes('\0')) return null;
  return { ok: false, error: `${label} contains an unsupported character` };
}
