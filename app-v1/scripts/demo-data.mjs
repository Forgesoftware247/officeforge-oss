#!/usr/bin/env node
// Richer FAKE demo dataset for local Oak Office databases: a believable
// lawn-care / HVAC / home-services office (companies, contacts, a full
// pipeline, tickets, and activities) for training videos and design work.
//
//   DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:local
//   DATABASE_URL=postgres://postgres@localhost:5432/officeforge_dev npm run db:demo
//   DATABASE_URL=... npm run db:demo -- --remove     # delete only these rows
//
// Local only: refuses any non-local host (same guard as local-db.mjs).
// Every id starts with "de000000-", so the set is idempotent (re-running
// inserts nothing new) and --remove deletes exactly these rows and nothing
// else. Names are invented; emails use example.com; phones use 555-01xx.
// Dates are relative to "now", so the dashboard always looks current.
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { isLocalDatabaseUrl } from './local-db.mjs';

export const ID_PREFIX = 'de000000';
const id = (kind, n) => `${ID_PREFIX}-${kind}-4000-8000-${String(n).padStart(12, '0')}`;
// kind is a 4-hex-digit table tag
const K = { company: '0c00', contact: '0c01', deal: '0d00', ticket: '0e00', activity: '0a00' };

const COMPANIES = [
  ['Magnolia Ridge HOA', '555-0101', 'https://example.com/magnolia'],
  ['Pecan Grove Apartments', '555-0102', null],
  ['Riverbend Dental', '555-0103', 'https://example.com/riverbend'],
  ['Cypress Creek Church', '555-0104', null],
  ['Delta Feed & Seed', '555-0105', 'https://example.com/deltafeed'],
  ['Oak Hollow Elementary PTO', '555-0106', null],
  ['Bayou Storage Units', '555-0107', null],
  ['Sunbelt Realty Group', '555-0108', 'https://example.com/sunbelt'],
  ['Hattiesburg Family Clinic', '555-0109', null],
  ['Longleaf Office Park', '555-0110', 'https://example.com/longleaf'],
];

const PEOPLE = [
  ['Avery Brooks', 0], ['Jordan Hale', 0], ['Casey Monroe', 1], ['Riley Dawson', 1],
  ['Morgan Pierce', 2], ['Taylor Quinn', 3], ['Drew Holloway', 4], ['Jamie Ellison', 5],
  ['Reese Calloway', 6], ['Parker Vance', 7], ['Quinn Barlow', 7], ['Skyler Reed', 8],
  ['Hayden Cole', 9], ['Emerson Tate', 9], ['Rowan Pike', null], ['Sage Whitaker', null],
  ['Blake Harmon', null], ['Logan Fisher', null],
];

// [name, companyIdx, contactIdx, stage, amount $, ageDays, lostReason]
const DEALS = [
  ['HOA common-area mowing, 2027 season', 0, 0, 'proposal', 18400, 12],
  ['Entrance bed refresh + mulch', 0, 1, 'won', 3200, 40],
  ['Apartment weekly service contract', 1, 2, 'negotiation', 26500, 9],
  ['Irrigation repair, building C', 1, 3, 'qualified', 1850, 4],
  ['Dental office landscape upkeep', 2, 4, 'new', null, 1],
  ['Church lawn + leaf removal', 3, 5, 'won', 4600, 55],
  ['Feed store lot edging', 4, 6, 'lost', 900, 30, 'Chose a cheaper crew'],
  ['School playground sod install', 5, 7, 'proposal', 7200, 6],
  ['Storage lot weed control', 6, 8, 'qualified', 2400, 3],
  ['Realty listings: 6 yard cleanups', 7, 9, 'won', 5400, 21],
  ['Clinic seasonal color beds', 8, 11, 'negotiation', 3900, 15],
  ['Office park annual maintenance', 9, 12, 'proposal', 31000, 18],
  ['Backyard drainage fix', null, 14, 'new', null, 0],
  ['Front yard redesign', null, 15, 'qualified', 6800, 7],
  ['One-time spring cleanup', null, 16, 'won', 450, 10],
  ['Tree trimming (3 oaks)', null, 17, 'lost', 1200, 25, 'Customer postponed to next year'],
];

// [title, companyIdx, contactIdx, assigneeIdx, stage, priority, slaInDays]
const TICKETS = [
  ['Sprinkler head broken near pool', 1, 2, 0, 'new', 'high', 1],
  ['Missed mow on Tuesday route', 0, 0, 1, 'in_progress', 'urgent', -1],
  ['Invoice question about mulch', 0, 1, null, 'waiting', 'low', 5],
  ['Fire ant mounds by playground', 5, 7, 0, 'new', 'high', 2],
  ['Gate code changed — update route notes', 6, 8, 1, 'resolved', 'medium', null],
  ['Request to move service day to Friday', 9, 13, null, 'closed', 'low', null],
];

// [kind, title, body, contactIdx, companyIdx, dealIdx, ticketIdx, ageDays, task: {dueInDays, done}]
const ACTIVITIES = [
  ['call', 'Board walk-through', 'Walked the common areas with the HOA president; wants weekly mowing April to October.', 0, 0, 0, null, 11],
  ['task', 'Send revised HOA proposal', 'Add the twice-monthly option the board asked about.', 0, 0, 0, null, 2, { dueInDays: 1, done: false }],
  ['meeting', 'Apartment manager on site', 'Reviewed buildings A to D; irrigation in C needs repair first.', 2, 1, 2, null, 8],
  ['task', 'Price irrigation parts', 'Two rotor heads and a valve for building C.', 3, 1, 3, null, 3, { dueInDays: -1, done: false }],
  ['note', 'Prefers text over email', 'Office manager asked for texts, not emails, about schedule changes.', 4, 2, null, null, 1],
  ['task', 'Confirm church fall schedule', null, 5, 3, 5, null, 20, { dueInDays: -10, done: true }],
  ['note', 'Lost to lower bid', 'They went with a crew $200 cheaper. Check back in spring.', 6, 4, 6, null, 28],
  ['call', 'PTO wants sod before field day', 'Field day is in 3 weeks; sod must be down 10 days before.', 7, 5, 7, null, 5],
  ['task', 'Treat fire ant mounds', 'Use the kid-safe bait near the playground.', 7, 5, null, 3, 1, { dueInDays: 2, done: false }],
  ['meeting', 'Office park walk with facilities', 'Annual contract review; they want quarterly reports.', 12, 9, 11, null, 16],
  ['note', 'Gate code updated', 'New code is in the route notes (not stored here).', 8, 6, null, 4, 4],
  ['task', 'Call about Tuesday miss', 'Apologize and schedule a make-up mow.', 0, 0, null, 1, 0, { dueInDays: 0, done: false }],
];

const daysAgo = (now, d) => new Date(now.getTime() - d * 86_400_000).toISOString();
const daysAhead = (now, d) => new Date(now.getTime() + d * 86_400_000).toISOString();

// Pure: returns row arrays. Exported for unit tests.
export function buildDemoData(now = new Date()) {
  const companies = COMPANIES.map(([name, phone, website], i) => ({ id: id(K.company, i + 1), name, phone, website, created_at: daysAgo(now, 60 - i) }));
  const contacts = PEOPLE.map(([name, co], i) => ({
    id: id(K.contact, i + 1),
    company_id: co === null ? null : companies[co].id,
    display_name: name,
    email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`,
    phone: `555-01${String(20 + i).padStart(2, '0')}`,
    created_at: daysAgo(now, 50 - i),
  }));
  const deals = DEALS.map(([name, co, ct, stage, amount, age, lost], i) => ({
    id: id(K.deal, i + 1), name,
    company_id: co === null ? null : companies[co].id,
    contact_id: contacts[ct].id,
    stage_key: stage,
    amount_cents: amount === null ? null : amount * 100,
    lost_reason: stage === 'lost' ? lost : null,
    created_at: daysAgo(now, age),
  }));
  const tickets = TICKETS.map(([title, co, ct, asg, stage, priority, sla], i) => ({
    id: id(K.ticket, i + 1), title, description: null,
    company_id: companies[co].id, contact_id: contacts[ct].id,
    assignee_id: asg === null ? null : contacts[asg].id,
    stage_key: stage, priority,
    sla_due_at: sla === null ? null : daysAhead(now, sla),
    created_at: daysAgo(now, 6 - i),
  }));
  const activities = ACTIVITIES.map(([kind, title, body, ct, co, dl, tk, age, task], i) => ({
    id: id(K.activity, i + 1), kind, title, body,
    status: kind === 'task' ? (task.done ? 'done' : 'open') : null,
    due_at: kind === 'task' ? daysAhead(now, task.dueInDays) : null,
    completed_at: kind === 'task' && task.done ? daysAgo(now, age - 1) : null,
    contact_id: ct === null ? null : contacts[ct].id,
    company_id: co === null ? null : companies[co].id,
    deal_id: dl === null ? null : deals[dl].id,
    ticket_id: tk === null ? null : tickets[tk].id,
    assignee_id: kind === 'task' ? contacts[0].id : null,
    created_at: daysAgo(now, age),
  }));
  return { companies, contacts, deals, tickets, activities };
}

const ORDER = ['companies', 'contacts', 'deals', 'tickets', 'activities'];

async function insertRows(client, table, rows) {
  let inserted = 0;
  for (const row of rows) {
    const cols = Object.keys(row);
    const res = await client.query(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT (id) DO NOTHING`,
      cols.map((c) => row[c]),
    );
    inserted += res.rowCount ?? 0;
  }
  return inserted;
}

export async function applyDemoData(databaseUrl, { remove = false, now = new Date() } = {}) {
  if (!isLocalDatabaseUrl(databaseUrl)) {
    throw new Error('Refusing to run: DATABASE_URL must point at localhost, 127.0.0.1, ::1, or a unix socket. Demo data is local-only.');
  }
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN');
    const result = {};
    if (remove) {
      for (const table of [...ORDER].reverse()) {
        const res = await client.query(`DELETE FROM ${table} WHERE id::text LIKE $1`, [`${ID_PREFIX}-%`]);
        result[table] = -(res.rowCount ?? 0);
      }
    } else {
      const data = buildDemoData(now);
      for (const table of ORDER) result[table] = await insertRows(client, table, data[table]);
    }
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    console.error('Set DATABASE_URL to a local Postgres database (run npm run db:local first).');
    process.exit(1);
  }
  const remove = process.argv.includes('--remove');
  applyDemoData(url, { remove })
    .then((r) => console.log(remove ? 'demo data removed' : 'demo data loaded', JSON.stringify(r)))
    .catch((err) => { console.error(err.message); process.exit(1); });
}
