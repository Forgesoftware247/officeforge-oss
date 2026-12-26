// Calendar-date check for ISO timestamps stored in timestamptz columns.
// Date.parse rolls impossible dates forward (2026-02-30 → March 2,
// 2026-02-29 → March 1) and still returns a finite number. Postgres
// rejects the original string, which used to 500 ticket and activity saves.

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeap(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function hasRealCalendarDate(raw) {
  if (typeof raw !== 'string' || !ISO_RE.test(raw)) return false;
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  if (month < 1 || month > 12 || day < 1) return false;
  const max = month === 2 && isLeap(year) ? 29 : DIM[month - 1];
  return day <= max;
}
