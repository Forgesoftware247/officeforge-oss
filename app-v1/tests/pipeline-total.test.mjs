import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pipelineTotal } from '../lib/pipeline-total.mjs';

test('sums BIGINT strings from pg, numeric sample rows, and unpriced deals', () => {
  assert.equal(pipelineTotal([
    { amount_cents: '850000' }, { amount_cents: '680000' },
    { amount_cents: 240000 }, { amount_cents: null },
  ]), 1770000);
  assert.equal(pipelineTotal([]), 0);
  assert.equal(pipelineTotal([{ amount_cents: '0' }]), 0);
});
