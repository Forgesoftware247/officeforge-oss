import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasRealCalendarDate } from '../lib/iso-timestamp.mjs';

test('impossible calendar dates are rejected even though Date.parse rolls them', () => {
  assert.equal(hasRealCalendarDate('2026-02-30T12:00:00Z'), false);
  assert.equal(hasRealCalendarDate('2026-02-29T12:00:00Z'), false);
  assert.equal(hasRealCalendarDate('2026-11-31T00:00:00Z'), false);
  assert.equal(hasRealCalendarDate('2026-04-31T00:00:00+00:00'), false);
  assert.equal(hasRealCalendarDate('2026-13-01T00:00:00Z'), false);
  assert.equal(hasRealCalendarDate('2026-00-10T00:00:00Z'), false);
  assert.equal(Number.isFinite(Date.parse('2026-02-30T12:00:00Z')), true);
});

test('real dates pass, including leap day and a zone-less wall time', () => {
  assert.equal(hasRealCalendarDate('2024-02-29T12:00:00Z'), true);
  assert.equal(hasRealCalendarDate('2000-02-29T00:00:00Z'), true);
  assert.equal(hasRealCalendarDate('2026-11-20T12:00:00Z'), true);
  assert.equal(hasRealCalendarDate('2026-11-20T12:00'), true);
  assert.equal(hasRealCalendarDate('2026-11-20T24:00:00Z'), true);
  assert.equal(hasRealCalendarDate('tomorrow'), false);
  assert.equal(hasRealCalendarDate(null), false);
});
