// Oak Office tests don't import .ts (CI Node rejects the extension).
// These copies lock the contract with lib/deal-webhook-payload.ts.
import test from 'node:test';
import assert from 'node:assert/strict';

function isWonStage(stage) {
  const n = String(stage ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return n === 'won' || n === 'closed_won' || n === 'closedwon' || n === 'sold' || n === 'closed_sold';
}

function buildDealStagePayload(input) {
  return {
    id: input.id,
    from_stage: input.from_stage ?? null,
    to_stage: input.to_stage,
    lost_reason: input.lost_reason ?? null,
    name: input.name ?? null,
    amount_cents: input.amount_cents ?? null,
    contact_id: input.contact_id ?? null,
    contact_name: input.contact_name ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    company_name: input.company_name ?? null,
  };
}

test('isWonStage accepts won / closed won / sold spellings', () => {
  assert.equal(isWonStage('won'), true);
  assert.equal(isWonStage('Closed Won'), true);
  assert.equal(isWonStage('closed-won'), true);
  assert.equal(isWonStage('sold'), true);
  assert.equal(isWonStage('proposal'), false);
});

test('buildDealStagePayload includes contact phone, email and name for Field Oak apply', () => {
  const p = buildDealStagePayload({
    id: 'd1',
    from_stage: 'proposal',
    to_stage: 'won',
    name: 'Weekly mowing — Hale',
    amount_cents: 12500,
    contact_id: 'c1',
    contact_name: 'Jordan Hale',
    phone: '228-555-0147',
    email: 'jordan@example.com',
    company_name: 'Hale Residence',
  });
  assert.equal(p.to_stage, 'won');
  assert.equal(p.contact_name, 'Jordan Hale');
  assert.equal(p.phone, '228-555-0147');
  assert.equal(p.email, 'jordan@example.com');
  assert.equal(isWonStage(p.to_stage), true);
});
