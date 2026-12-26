import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDemoSetupEnabled } from '../lib/demo-setup-flag.mjs';
import {
  passwordsMatch,
  createPasscodeLimiter,
  PASSCODE_MAX_FAILURES,
  PASSCODE_LOCKOUT_MS,
  clientIp,
} from '../lib/passcode.mjs';

test('OF_DEMO_SETUP is off unless explicitly on/1/true', () => {
  assert.equal(isDemoSetupEnabled({}), false);
  assert.equal(isDemoSetupEnabled({ OF_DEMO_SETUP: 'off' }), false);
  assert.equal(isDemoSetupEnabled({ OF_DEMO_SETUP: 'yes' }), false);
  assert.equal(isDemoSetupEnabled({ OFFICE_DEMO_PASSWORD: 'secret' }), false);
  for (const v of ['on', 'ON', ' on ', '1', 'true', 'TRUE']) {
    assert.equal(isDemoSetupEnabled({ OF_DEMO_SETUP: v }), true, v);
  }
});

test('passwordsMatch is exact, rejects missing values, and does not throw on a mismatch', () => {
  assert.equal(passwordsMatch('pw', 'pw'), true);
  assert.equal(passwordsMatch('pw', 'other'), false);
  assert.equal(passwordsMatch('', 'pw'), false);
  assert.equal(passwordsMatch(null, 'pw'), false);
  assert.equal(passwordsMatch('pw', undefined), false);
});

test('passcode limiter locks an IP after 5 failures and clears on success', () => {
  let now = 1_000_000;
  const lim = createPasscodeLimiter({ now: () => now });
  const ip = '203.0.113.10';
  for (let i = 0; i < PASSCODE_MAX_FAILURES - 1; i++) {
    assert.equal(lim.recordFailure(ip).ok, true, String(i));
  }
  const locked = lim.recordFailure(ip);
  assert.equal(locked.ok, false);
  assert.ok(locked.retryAfterSec >= 60);
  assert.equal(lim.check(ip).ok, false);
  assert.equal(lim.check('198.51.100.20').ok, true);
  now += PASSCODE_LOCKOUT_MS + 1;
  assert.equal(lim.check(ip).ok, true);
  lim.recordFailure(ip);
  lim.recordSuccess(ip);
  assert.equal(lim.check(ip).ok, true);
});

test('clientIp reads the first x-forwarded-for hop', () => {
  const req = new Request('https://example.test/api/office-gate', {
    headers: { 'x-forwarded-for': ' 203.0.113.7, 10.0.0.1', 'x-real-ip': '10.0.0.1' },
  });
  assert.equal(clientIp(req), '203.0.113.7');
  assert.equal(clientIp(new Request('https://example.test/api/office-gate')), 'unknown');
});
