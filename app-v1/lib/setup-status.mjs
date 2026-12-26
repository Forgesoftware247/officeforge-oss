// Oak Office setup checklist — what is configured, what is missing, and
// who has to act. Pure function of the environment (plus optional live
// database probe results), so it is unit-tested under plain Node.
//
// SECURITY: this module reports only whether a setting is present. It never
// returns, logs, hashes or partially shows a value — not even a prefix or a
// length — and tests feed real-looking secrets to prove none leak.

import { isDemoGateBypassed } from './demo-gate-flag.mjs';

const present = (env, key) => typeof env[key] === 'string' && env[key].trim().length > 0;
const truthy = (env, key) => ['true', '1', 'on', 'yes'].includes(String(env[key] ?? '').trim().toLowerCase());

/**
 * @param {Record<string, string | undefined>} env
 * @param {{ reachable?: boolean | null, schemaApplied?: boolean | null }} [db]
 */
export function setupChecklist(env = {}, db = {}) {
  const hasDb = present(env, 'DATABASE_URL');
  const items = [
    {
      id: 'database_url', label: 'Database connection (DATABASE_URL)', ok: hasDb, required: true, owner: 'Owner',
      detail: hasDb ? 'Set.' : 'Not set. The owner adds the Neon pooled connection string in the Vercel dashboard (Production and Preview), then redeploys. Never paste it in chat.',
      unblocks: 'Real data, team logins, sequences, Field Oak sync',
    },
    {
      id: 'database_reachable', label: 'Database answers', ok: db.reachable === true, required: true, owner: 'Owner',
      detail: !hasDb ? 'Waiting on DATABASE_URL.' : db.reachable === true ? 'Connected.' : 'Could not connect. Check the connection string in Vercel.',
      unblocks: 'Everything that reads or writes data',
    },
    {
      id: 'schema', label: 'Oak Office tables created', ok: db.schemaApplied === true, required: true, owner: 'Chief of Staff (after the owner OKs)',
      detail: !hasDb || db.reachable !== true ? 'Waiting on the database.' : db.schemaApplied ? 'Created.' : 'Not created yet. Run demo setup once the database is connected (needs the owner\'s OK).',
      unblocks: 'Contacts, deals, tickets, boards, sequences',
    },
    {
      id: 'gate', label: 'Demo passcode (OFFICE_DEMO_PASSWORD)', ok: present(env, 'OFFICE_DEMO_PASSWORD'), required: true, owner: 'Owner',
      detail: isDemoGateBypassed(env)
        ? (present(env, 'OFFICE_DEMO_PASSWORD')
          ? 'Set. The passcode gate is temporarily bypassed for demoing. Set DISABLE_DEMO_GATE=false before shipping to lock the demo again.'
          : 'Not set. The passcode gate is temporarily bypassed for demoing. Set the passcode and DISABLE_DEMO_GATE=false before shipping.')
        : (present(env, 'OFFICE_DEMO_PASSWORD') ? 'Set. The demo is locked behind the passcode.' : 'Not set. Nobody can unlock the demo.'),
      unblocks: 'Signing in to the demo',
    },
    {
      id: 'sync_key', label: 'Field Oak sync key (SYNC_API_KEY)', ok: present(env, 'SYNC_API_KEY'), required: false, owner: 'Owner',
      detail: present(env, 'SYNC_API_KEY') ? 'Set.' : 'Not set. Field Oak cannot push jobs, estimates and invoices here yet. The same key goes on both apps.',
      unblocks: 'Field Oak to Oak Office sync',
    },
    {
      id: 'webhooks', label: 'Outbound webhooks (optional, off by default)',
      ok: truthy(env, 'OFFICE_WEBHOOK_DELIVERY') && present(env, 'OFFICE_WEBHOOK_OUTBOUND_URL') && present(env, 'OFFICE_WEBHOOK_SIGNING_SECRET'),
      required: false, owner: 'Owner',
      detail: [
        `delivery flag ${truthy(env, 'OFFICE_WEBHOOK_DELIVERY') ? 'on' : 'off'}`,
        `URL ${present(env, 'OFFICE_WEBHOOK_OUTBOUND_URL') ? 'set' : 'not set'}`,
        `signing secret ${present(env, 'OFFICE_WEBHOOK_SIGNING_SECRET') ? 'set' : 'not set'}`,
      ].join(', ') + '.',
      unblocks: 'Pushing contact and deal events to other tools',
    },
  ];
  const requiredMissing = items.filter((i) => i.required && !i.ok).length;
  return { items, requiredMissing, ready: requiredMissing === 0 };
}
