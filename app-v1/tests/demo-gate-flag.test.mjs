import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDemoGateBypassed } from '../lib/demo-gate-flag.mjs';
import { authorizeStateRequest } from '../lib/my-tasks-state.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('demo gate bypass is on unless DISABLE_DEMO_GATE is explicitly false', () => {
  assert.equal(isDemoGateBypassed({}), true);
  assert.equal(isDemoGateBypassed({ DISABLE_DEMO_GATE: '' }), true);
  assert.equal(isDemoGateBypassed({ DISABLE_DEMO_GATE: 'true' }), true);
  assert.equal(isDemoGateBypassed({ DISABLE_DEMO_GATE: 'on' }), true);
  for (const v of ['false', 'FALSE', ' false ', '0', 'off', 'no']) {
    assert.equal(isDemoGateBypassed({ DISABLE_DEMO_GATE: v }), false, v);
  }
});

test('passcode gate source stays in place for middleware, unlock, and office-gate', () => {
  const middleware = readFileSync(join(ROOT, 'middleware.ts'), 'utf8');
  const unlock = readFileSync(join(ROOT, 'app/unlock/page.tsx'), 'utf8');
  const officeGate = readFileSync(join(ROOT, 'app/api/office-gate/route.ts'), 'utf8');
  assert.match(middleware, /demoCookieValue/);
  assert.match(middleware, /of_demo/);
  assert.match(middleware, /\/unlock/);
  assert.match(middleware, /isDemoGateBypassed/);
  assert.match(unlock, /Unlock demo/);
  assert.match(officeGate, /passwordsMatch/);
  assert.match(officeGate, /of_demo/);
});

function withEnv(patch, fn) {
  const keys = Object.keys(patch);
  const prev = {};
  for (const key of keys) prev[key] = process.env[key];
  try {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return fn();
  } finally {
    for (const key of keys) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
}

const req = { headers: { get: () => null } };

test('my-tasks state allows hosted requests when the demo gate bypass is on', () => {
  withEnv({
    DISABLE_DEMO_GATE: undefined,
    OFFICE_DEMO_PASSWORD: undefined,
    MY_TASKS_READ_TOKEN: undefined,
    VERCEL_ENV: 'production',
  }, () => {
    const auth = authorizeStateRequest(req);
    assert.equal(auth.ok, true);
  });
});

test('my-tasks state still refuses a hosted request with no passcode when the gate is restored', () => {
  withEnv({
    DISABLE_DEMO_GATE: 'false',
    OFFICE_DEMO_PASSWORD: undefined,
    MY_TASKS_READ_TOKEN: undefined,
    VERCEL_ENV: 'production',
  }, () => {
    const auth = authorizeStateRequest(req);
    assert.equal(auth.ok, false);
    assert.equal(auth.status, 401);
  });
});
