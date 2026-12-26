import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv, centsToDollars, exportFilename } from '../lib/csv.mjs';

test('quotes commas, quotes, and newlines (RFC 4180)', () => {
  assert.equal(csvCell('Smith, John'), '"Smith, John"');
  assert.equal(csvCell('5" pipe'), '"5"" pipe"');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(undefined), '');
  assert.equal(csvCell(0), '0');
});

test('neutralizes spreadsheet formulas from public intake text', () => {
  assert.equal(csvCell('=HYPERLINK("http://x","click")'), `"'=HYPERLINK(""http://x"",""click"")"`);
  assert.equal(csvCell('+1 555 0100'), "'+1 555 0100");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('\tx'), "'\tx");
});

test('keeps plain negative numbers numeric', () => {
  assert.equal(csvCell('-12.50'), '-12.50');
  assert.equal(csvCell(-3), '-3');
});

test('toCsv adds a BOM, CRLF line endings, and a header row', () => {
  const out = toCsv(['Name', 'Amount ($)'], [['A', '12.00'], ['B, Inc', '']]);
  assert.ok(out.startsWith('\uFEFFName,Amount ($)\r\n'));
  assert.ok(out.endsWith('"B, Inc",\r\n'));
  assert.equal(out.split('\r\n').length, 4);
});

test('money: BIGINT strings and numbers to dollars', () => {
  assert.equal(centsToDollars('1250000'), '12500.00');
  assert.equal(centsToDollars(99), '0.99');
  assert.equal(centsToDollars(null), '');
  assert.equal(centsToDollars('nope'), '');
});

test('dated filename', () => {
  assert.equal(exportFilename('deals', new Date('2026-11-19T18:00:00Z')), 'oak-office-deals-2026-11-19.csv');
});
