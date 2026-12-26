import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rejectNul } from '../lib/text-field.mjs';
import { asRecord } from '../lib/request-body.mjs';

test('a null byte in text is rejected; other values are left alone', () => {
  assert.equal(rejectNul('Ada Lovelace', 'display_name'), null);
  assert.equal(rejectNul('Ada 😀', 'display_name'), null);
  assert.deepEqual(rejectNul('Ada\0Lovelace', 'display_name'), {
    ok: false,
    error: 'display_name contains an unsupported character',
  });
  assert.equal(rejectNul(null, 'name'), null);
  assert.equal(rejectNul(12, 'name'), null);
});

test('only a JSON object is a request body', () => {
  assert.deepEqual(asRecord({ name: 'Ada' }), { name: 'Ada' });
  assert.deepEqual(asRecord({}), {});
  assert.equal(asRecord(null), null);
  assert.equal(asRecord([]), null);
  assert.equal(asRecord('Ada'), null);
  assert.equal(asRecord(1), null);
  assert.equal(asRecord(undefined), null);
});
