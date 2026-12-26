import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTACT_PATCH_COLUMNS,
  activityColumnsToWrite,
  presentColumns,
} from '../lib/patch-columns.mjs';

test('a contact patch writes only the fields the request sent', () => {
  assert.deepEqual(presentColumns({ phone: '222' }, CONTACT_PATCH_COLUMNS), ['phone']);
  assert.deepEqual(
    presentColumns({ phone: '222', display_name: 'Ada' }, CONTACT_PATCH_COLUMNS),
    ['display_name', 'phone'],
  );
  assert.deepEqual(presentColumns({}, CONTACT_PATCH_COLUMNS), []);
  assert.deepEqual(presentColumns(null, CONTACT_PATCH_COLUMNS), []);
  assert.deepEqual(presentColumns([], CONTACT_PATCH_COLUMNS), []);
});

test('an activity patch does not rewrite fields the request left alone', () => {
  assert.deepEqual(activityColumnsToWrite({ title: 'Call back' }), ['title']);
  assert.deepEqual(activityColumnsToWrite({ status: 'done' }), ['status', 'completed_at']);
  assert.deepEqual(activityColumnsToWrite({ kind: 'note' }), ['kind', 'status', 'due_at', 'completed_at']);
  assert.deepEqual(activityColumnsToWrite({}), []);
  assert.deepEqual(activityColumnsToWrite(null), []);
});
