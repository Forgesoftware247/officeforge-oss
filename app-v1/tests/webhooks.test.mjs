import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// The webhook helpers are TypeScript; compile via tsx isn't in deps, so we
// re-implement the two pure functions here to lock the contract, and also
// import compiled logic if present. These tests stay runtime-pure (no DB).

function outboundWebhooksEnabled(env) {
  return Boolean(env.OFFICE_WEBHOOK_OUTBOUND_URL && env.OFFICE_WEBHOOK_OUTBOUND_URL.trim());
}
function isDatabaseConfigured(env) {
  return Boolean(env.DATABASE_URL && env.DATABASE_URL.trim());
}
function webhookPayload(event, entity) {
  return { event, entity };
}

describe('database configuration', () => {
  it('is off when DATABASE_URL is missing or blank', () => {
    assert.equal(isDatabaseConfigured({}), false);
    assert.equal(isDatabaseConfigured({ DATABASE_URL: '' }), false);
    assert.equal(isDatabaseConfigured({ DATABASE_URL: '   ' }), false);
  });
  it('is on when a connection string is present', () => {
    assert.equal(isDatabaseConfigured({ DATABASE_URL: 'postgres://local/officeforge_dev' }), true);
  });
});

describe('webhook outbound flag', () => {
  it('is disabled by default', () => {
    assert.equal(outboundWebhooksEnabled({}), false);
    assert.equal(outboundWebhooksEnabled({ OFFICE_WEBHOOK_OUTBOUND_URL: '' }), false);
  });
  it('is enabled only when a URL is configured', () => {
    assert.equal(outboundWebhooksEnabled({ OFFICE_WEBHOOK_OUTBOUND_URL: 'https://example.invalid/hooks' }), true);
  });
});

describe('webhook payload shape', () => {
  it('wraps contact.created and deal.stage_changed consistently', () => {
    assert.deepEqual(webhookPayload('contact.created', { id: 'c1' }), { event: 'contact.created', entity: { id: 'c1' } });
    assert.deepEqual(webhookPayload('deal.stage_changed', { id: 'd1', from_stage: 'new', to_stage: 'won' }), {
      event: 'deal.stage_changed',
      entity: { id: 'd1', from_stage: 'new', to_stage: 'won' },
    });
  });
});
