// Dollar display and form parsing. Pure so unit tests and both the
// server pages and the browser forms share one implementation.
//
// pg returns BIGINT cents as strings. Number(cents) / 100 then
// toLocaleString() drops a trailing zero ($12.50 shows as $12.5).
// Typing "$1,250" or "1,250.50" into the deal form used to become NaN
// because Number() does not understand a dollar sign or a thousands comma.

export function formatUsdFromCents(cents) {
  if (cents === null || cents === undefined || cents === '') return '';
  const n = Number(cents);
  if (!Number.isFinite(n)) return '';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n / 100);
}

// Dollars typed by a person → integer cents. Empty → null. Anything that
// is not a non-negative dollar amount → NaN (the form shows an error).
// Half-up on the third decimal so 1.005 is 101 cents, not 100.
export function dollarsToCents(raw) {
  if (raw === null || raw === undefined) return null;
  const t = String(raw).trim().replace(/[$,\s]/g, '');
  if (t === '') return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return Number.NaN;
  const [whole, frac = ''] = t.split('.');
  let cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (frac.length > 2 && frac[2] >= '5') cents += 1;
  return Number.isSafeInteger(cents) ? cents : Number.NaN;
}

// API amount_cents. Matches the deals/campaigns integer convention, and
// refuses values JS cannot store exactly (those used to reach Postgres
// and 500 with "integer out of range" or get saved as a different amount).
export function parseAmountCents(raw) {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    return { ok: false, error: 'amount_cents must be a non-negative integer' };
  }
  if (n > Number.MAX_SAFE_INTEGER) {
    return { ok: false, error: 'amount_cents must be a non-negative safe integer' };
  }
  return { ok: true, value: n };
}
