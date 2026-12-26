import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isFollowUpsEnabled, isFollowUpsPageHidden, localDay, bucketTasks, staleDeals, parseStaleDays } from '../lib/follow-ups.mjs';

// 12:00 PM CST on Thu Nov 19 2026.
const NOW = '2026-11-19T18:00:00Z';

test('flag is off unless FF_FOLLOW_UPS=on', () => {
  assert.equal(isFollowUpsEnabled({}), false);
  assert.equal(isFollowUpsEnabled({ FF_FOLLOW_UPS: 'yes' }), false);
  assert.equal(isFollowUpsEnabled({ FF_FOLLOW_UPS: 'on' }), true);
});

test('the queue page is hidden unless the flag is on; the API path is separate', () => {
  assert.equal(isFollowUpsPageHidden('/follow-ups', {}), true);
  assert.equal(isFollowUpsPageHidden('/follow-ups/', {}), true);
  assert.equal(isFollowUpsPageHidden('/follow-ups/extra', {}), true);
  assert.equal(isFollowUpsPageHidden('/follow-ups', { FF_FOLLOW_UPS: 'on' }), false);
  assert.equal(isFollowUpsPageHidden('/api/follow-ups', {}), false);
  assert.equal(isFollowUpsPageHidden('/workspace', {}), false);
});

test('localDay uses office time, not UTC', () => {
  // 11:30 PM CST Nov 19 is already Nov 20 in UTC.
  assert.equal(localDay('2026-11-20T05:30:00Z'), '2026-11-19');
  assert.equal(localDay('2026-11-20T05:30:00Z', 'UTC'), '2026-11-20');
  assert.equal(localDay('garbage'), null);
});

test('bucketTasks: overdue / today / week / later / no date; skips done + non-tasks', () => {
  const b = bucketTasks([
    { id: 'a', kind: 'task', status: 'open', title: 'Past', due_at: '2026-11-19T17:00:00Z' },
    { id: 'b', kind: 'task', status: 'open', title: 'Tonight', due_at: '2026-11-20T04:00:00Z' }, // 10 PM CST today
    { id: 'c', kind: 'task', status: 'open', title: 'Tomorrow', due_at: '2026-11-20T15:00:00Z' },
    { id: 'd', kind: 'task', status: 'open', title: 'Next month', due_at: '2026-12-20T15:00:00Z' },
    { id: 'e', kind: 'task', status: 'open', title: 'Someday', due_at: null },
    { id: 'f', kind: 'task', status: 'done', title: 'Done', due_at: '2026-11-01T00:00:00Z' },
    { id: 'g', kind: 'note', status: null, title: 'Note', due_at: null },
  ], NOW);
  assert.deepEqual(
    Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.map((t) => t.id)])),
    { overdue: ['a'], today: ['b'], week: ['c'], later: ['d'], no_date: ['e'] }
  );
});

test('bucketTasks sorts each bucket by due time', () => {
  const b = bucketTasks([
    { status: 'open', title: 'x2', due_at: '2026-11-10T00:00:00Z' },
    { status: 'open', title: 'x1', due_at: '2026-11-01T00:00:00Z' },
  ], NOW);
  assert.deepEqual(b.overdue.map((t) => t.title), ['x1', 'x2']);
});

test('staleDeals: quiet open deals, coldest first; scheduled follow-up or closed = not cold', () => {
  const s = staleDeals([
    { name: 'Quiet', stage_key: 'proposal', created_at: '2026-10-01T00:00:00Z', last_activity_at: '2026-11-01T00:00:00Z' },
    { name: 'Never touched', stage_key: 'new', created_at: '2026-10-01T00:00:00Z', last_activity_at: null },
    { name: 'Fresh', stage_key: 'new', created_at: '2026-10-01T00:00:00Z', last_activity_at: '2026-11-18T00:00:00Z' },
    { name: 'Scheduled', stage_key: 'qualified', created_at: '2026-10-01T00:00:00Z', next_task_due_at: '2026-11-25T00:00:00Z' },
    { name: 'Won', stage_key: 'won', created_at: '2026-01-01T00:00:00Z' },
  ], NOW, 14);
  assert.deepEqual(s.map((d) => d.name), ['Never touched', 'Quiet']);
  assert.equal(s[1].days_quiet, 18);
});

test('parseStaleDays clamps to 1..365 integers', () => {
  assert.equal(parseStaleDays('7'), 7);
  assert.equal(parseStaleDays('0'), 14);
  assert.equal(parseStaleDays('abc'), 14);
  assert.equal(parseStaleDays(null), 14);
  assert.equal(parseStaleDays('1000'), 14);
});
