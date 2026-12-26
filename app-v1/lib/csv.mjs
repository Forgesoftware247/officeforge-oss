// RFC 4180 CSV writer for office exports. Pure and dependency-free so it is
// unit-tested directly (tests/csv.test.mjs).
//
// Spreadsheet formula injection: a cell that starts with = + - @ (or a tab /
// carriage return) is executed as a formula by Excel, Sheets, and Numbers.
// CRM text comes from intake forms the public can fill in, so such cells are
// prefixed with an apostrophe, the standard OWASP mitigation. Plain negative
// numbers are left alone so money columns stay numeric.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  // BOM so Excel on Windows opens UTF-8 names (e.g. accents) correctly.
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function centsToDollars(cents) {
  if (cents === null || cents === undefined || cents === '') return '';
  const n = Number(cents);
  if (!Number.isFinite(n)) return '';
  return (n / 100).toFixed(2);
}

export function exportFilename(entity, now = new Date()) {
  const d = now.toISOString().slice(0, 10);
  return `oak-office-${entity}-${d}.csv`;
}
