import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDemoData, ID_PREFIX, applyDemoData } from '../scripts/demo-data.mjs';

const NOW = new Date('2026-11-19T12:00:00Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('every id is a valid uuid with the demo prefix, and unique', () => {
  const data = buildDemoData(NOW);
  const ids = Object.values(data).flat().map((r) => r.id);
  for (const id of ids) {
    assert.match(id, UUID);
    assert.ok(id.startsWith(`${ID_PREFIX}-`));
  }
  assert.equal(new Set(ids).size, ids.length);
});

test('references point at rows in the same set', () => {
  const d = buildDemoData(NOW);
  const has = (rows, id) => id === null || rows.some((r) => r.id === id);
  for (const c of d.contacts) assert.ok(has(d.companies, c.company_id));
  for (const x of d.deals) assert.ok(has(d.companies, x.company_id) && has(d.contacts, x.contact_id));
  for (const t of d.tickets) assert.ok(has(d.contacts, t.assignee_id) && has(d.contacts, t.contact_id));
  for (const a of d.activities) {
    assert.ok(has(d.deals, a.deal_id) && has(d.tickets, a.ticket_id) && has(d.contacts, a.contact_id));
    assert.ok(a.contact_id || a.company_id || a.deal_id || a.ticket_id, 'activity needs an association');
  }
});

test('rows satisfy the schema CHECK rules', () => {
  const d = buildDemoData(NOW);
  const stages = new Set(['new', 'qualified', 'proposal', 'negotiation', 'won', 'lost']);
  for (const x of d.deals) {
    assert.ok(stages.has(x.stage_key));
    assert.equal(x.stage_key === 'lost', Boolean(x.lost_reason), 'lost deals (only) carry a reason');
  }
  for (const t of d.tickets) assert.ok(['low', 'medium', 'high', 'urgent'].includes(t.priority));
  for (const a of d.activities) {
    if (a.kind === 'task') assert.ok(['open', 'done'].includes(a.status));
    else assert.ok(a.status === null && a.due_at === null && a.completed_at === null);
  }
});

test('covers every pipeline stage and has overdue work to show', () => {
  const d = buildDemoData(NOW);
  assert.equal(new Set(d.deals.map((x) => x.stage_key)).size, 6);
  assert.ok(d.activities.some((a) => a.kind === 'task' && a.status === 'open' && new Date(a.due_at) < NOW));
  assert.ok(d.tickets.some((t) => t.sla_due_at && new Date(t.sla_due_at) < NOW));
});

test('only fake contact details', () => {
  const d = buildDemoData(NOW);
  for (const c of d.contacts) {
    assert.match(c.email, /@example\.com$/);
    assert.match(c.phone, /^555-01\d\d$/);
  }
});

test('refuses a hosted database before connecting', async () => {
  await assert.rejects(applyDemoData('postgres://u:p@ep-x.us-east-2.aws.neon.tech/db'), /local-only/);
});
