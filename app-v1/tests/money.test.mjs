import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dollarsToCents, formatUsdFromCents, parseAmountCents } from '../lib/money.mjs';

test('dollar display keeps cents and thousands separators for pg strings', () => {
  assert.equal(formatUsdFromCents(1250), '$12.50');
  assert.equal(formatUsdFromCents('125050'), '$1,250.50');
  assert.equal(formatUsdFromCents(0), '$0.00');
  assert.equal(formatUsdFromCents('850000'), '$8,500.00');
  assert.equal(formatUsdFromCents(null), '');
  assert.equal(formatUsdFromCents('nope'), '');
});

test('typed amounts accept $, commas, and spaces, and round half-up', () => {
  assert.equal(dollarsToCents(''), null);
  assert.equal(dollarsToCents('   '), null);
  assert.equal(dollarsToCents('$1,250'), 125000);
  assert.equal(dollarsToCents('$1,250.50'), 125050);
  assert.equal(dollarsToCents('19.99'), 1999);
  assert.equal(dollarsToCents('12.5'), 1250);
  assert.equal(dollarsToCents('1.005'), 101);
  assert.equal(dollarsToCents('1.004'), 100);
  assert.equal(Number.isNaN(dollarsToCents('abc')), true);
  assert.equal(Number.isNaN(dollarsToCents('-4')), true);
  assert.equal(Number.isNaN(dollarsToCents('1.2.3')), true);
});

test('API cents reject values that are not safe integers', () => {
  assert.deepEqual(parseAmountCents(null), { ok: true, value: null });
  assert.deepEqual(parseAmountCents(''), { ok: true, value: null });
  assert.deepEqual(parseAmountCents(1500), { ok: true, value: 1500 });
  assert.deepEqual(parseAmountCents('1500'), { ok: true, value: 1500 });
  assert.equal(parseAmountCents(1.5).ok, false);
  assert.equal(parseAmountCents(-1).ok, false);
  assert.equal(parseAmountCents(1e21).ok, false);
  assert.match(parseAmountCents(1e21).error, /safe integer/);
  assert.equal(parseAmountCents(Number.MAX_SAFE_INTEGER).ok, true);
});
