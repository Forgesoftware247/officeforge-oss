// JSON `null`, arrays, and scalars parse successfully but are not objects.
// Route handlers that read body.name throw, which Next turns into a 500.

export function asRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw;
}
