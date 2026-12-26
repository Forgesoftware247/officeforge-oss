import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeError } from '../lib/error-copy.mjs';

test('database connection failures get the database copy', () => {
  for (const message of ['connect ECONNREFUSED 127.0.0.1:5432', 'Connection terminated unexpectedly', 'timeout exceeded when trying to connect', 'sorry, too many clients already']) {
    assert.equal(describeError(new Error(message)).kicker, 'DATABASE UNREACHABLE', message);
  }
  const e = new Error('x'); e.name = 'DatabaseNotConfiguredError';
  assert.equal(describeError(e).kicker, 'DATABASE UNREACHABLE');
});

test('anything else gets generic copy', () => {
  assert.equal(describeError(new Error('Cannot read properties of undefined')).kicker, 'SOMETHING WENT WRONG');
  assert.equal(describeError(undefined).kicker, 'SOMETHING WENT WRONG');
});

test('copy never echoes the raw error message', () => {
  const secretish = 'password authentication failed for user "x" at ep-abc.neon.tech ECONNREFUSED';
  const copy = describeError(new Error(secretish));
  for (const v of Object.values(copy)) {
    assert.ok(!v.includes('neon.tech') && !v.includes('password authentication'));
  }
});

test('a production server error (digest only, message stripped) gets the server copy', () => {
  const e = new Error('An error occurred in the Server Components render.');
  e.digest = '1234567890';
  assert.equal(describeError(e).kicker, 'SERVER ERROR');
});
