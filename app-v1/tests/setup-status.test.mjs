import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setupChecklist } from '../lib/setup-status.mjs';

const SECRETS = {
  DATABASE_URL: 'postgresql://neon_user:SuperSecretPw123@ep-cool-host-123456.us-east-2.aws.neon.tech/officeforge?sslmode=require',
  OFFICE_DEMO_PASSWORD: 'hunter2-demo-pass',
  SYNC_API_KEY: 'sync_live_9f8e7d6c5b4a',
  OFFICE_WEBHOOK_DELIVERY: 'true',
  OFFICE_WEBHOOK_OUTBOUND_URL: 'https://hooks.example.com/secret-path-abc',
  OFFICE_WEBHOOK_SIGNING_SECRET: 'whsec_topsecretvalue',
};

describe('setup checklist', () => {
  it('nothing set: every required item is missing and the database ones explain why', () => {
    const r = setupChecklist({}, {});
    assert.equal(r.ready, false);
    assert.equal(r.requiredMissing, 4);
    const byId = Object.fromEntries(r.items.map((i) => [i.id, i]));
    assert.match(byId.database_url.detail, /Never paste it in chat/);
    assert.equal(byId.database_reachable.detail, 'Waiting on DATABASE_URL.');
    assert.equal(byId.schema.detail, 'Waiting on the database.');
    assert.equal(byId.sync_key.required, false);
  });

  it('everything set and the database is ready: ready, nothing missing', () => {
    const r = setupChecklist(SECRETS, { reachable: true, schemaApplied: true });
    assert.equal(r.ready, true);
    assert.equal(r.requiredMissing, 0);
    assert.ok(r.items.every((i) => i.ok));
  });

  it('database set but unreachable or empty is reported, not hidden', () => {
    const down = setupChecklist({ DATABASE_URL: SECRETS.DATABASE_URL }, { reachable: false });
    assert.equal(down.items.find((i) => i.id === 'database_reachable').ok, false);
    const empty = setupChecklist({ DATABASE_URL: SECRETS.DATABASE_URL }, { reachable: true, schemaApplied: false });
    assert.match(empty.items.find((i) => i.id === 'schema').detail, /Not created yet/);
  });

  it('never leaks any part of a secret value', () => {
    const out = JSON.stringify([setupChecklist(SECRETS, { reachable: true, schemaApplied: true }), setupChecklist(SECRETS, { reachable: false })]);
    for (const v of Object.values(SECRETS)) {
      if (v === 'true') continue;
      for (const piece of [v, v.slice(0, 8), v.slice(-8)]) assert.equal(out.includes(piece), false, `leaked ${piece.slice(0, 3)}…`);
    }
    for (const word of ['SuperSecretPw', 'neon_user', 'ep-cool-host', 'hunter2', 'whsec_', 'hooks.example.com']) assert.equal(out.includes(word), false, word);
  });

  it('whitespace-only values count as not set; webhook needs all three parts', () => {
    const r = setupChecklist({ SYNC_API_KEY: '   ', OFFICE_WEBHOOK_DELIVERY: 'true', OFFICE_WEBHOOK_OUTBOUND_URL: 'https://x.example' });
    assert.equal(r.items.find((i) => i.id === 'sync_key').ok, false);
    const wh = r.items.find((i) => i.id === 'webhooks');
    assert.equal(wh.ok, false);
    assert.equal(wh.detail, 'delivery flag on, URL set, signing secret not set.');
  });
});
