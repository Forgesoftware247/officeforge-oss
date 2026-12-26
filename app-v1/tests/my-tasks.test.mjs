import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTION_RESULTS,
  COLUMN_KEYS,
  PROJECTS,
  applyAction,
  applyDone,
  applyNotes,
  applyOverlay,
  compareTasks,
  exportState,
  isOverdue,
  mergeOverlays,
  overlayFromTasks,
  parseBoard,
  parseOverlay,
  tasksInColumn,
} from '../lib/my-tasks.mjs';

const SEED_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'my-tasks.json');
const raw = JSON.parse(readFileSync(SEED_PATH, 'utf8'));
const board = parseBoard(raw);
const dataDir = dirname(SEED_PATH);
const crewBoard = parseBoard(JSON.parse(readFileSync(join(dataDir, 'crew-tasks.json'), 'utf8')));
const otherBoard = parseBoard(JSON.parse(readFileSync(join(dataDir, 'other-tasks.json'), 'utf8')));
const allBoards = [board, crewBoard, otherBoard];

test('seed file parses and covers every required column and project tag', () => {
  assert.ok(board.version >= 1);
  assert.deepEqual(board.columns.map((c) => c.key), COLUMN_KEYS.slice());
  const ids = board.tasks.map((t) => t.id);
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(board.tasks.length >= 15);
  for (const key of COLUMN_KEYS) {
    assert.ok(board.tasks.some((t) => t.column === key), `missing tasks in ${key}`);
  }
  const everything = allBoards.flatMap((b) => b.tasks);
  for (const project of PROJECTS) {
    assert.ok(everything.some((t) => t.project === project), `missing project ${project}`);
  }
});

test('demo owner board keeps waiting, todo, and done sample cards', () => {
  const byId = Object.fromEntries(board.tasks.map((t) => [t.id, t]));
  for (const id of ['can-spam', 'of-db', 'stripe-key', 'workspace-billing', 'lemon-squeezy', 'barnabas-live', 'archive-tom']) {
    assert.equal(byId[id].column, 'waiting', id);
  }
  for (const id of ['quote-api-decision', 'ff-ai-agent-decision']) {
    assert.equal(byId[id].column, 'todo', id);
  }
  for (const id of ['of-board-merge', 'domain-verify', 'ff-prs-67-70', 'muse-posting-approved']) {
    assert.equal(byId[id].column, 'done', id);
  }
  assert.equal(byId['workspace-billing'].due, '2026-11-30');
  assert.equal(byId['of-db'].project, 'Sites & Links');
  assert.ok(byId['of-db'].links.some((l) => l.href.startsWith('https://')));
  assert.equal(otherBoard.tasks.find((t) => t.id === 'bench-rollout').project, 'Forge Inventions');
  assert.match(otherBoard.tasks.find((t) => t.id === 'bedbreeze-gate-c').title, /\$100\.00/);
});

test('task ids are unique across all boards because they share one overlay', () => {
  const ids = allBoards.flatMap((b) => b.tasks.map((t) => t.id));
  assert.equal(ids.length, new Set(ids).size);
  assert.deepEqual(allBoards.map((b) => b.board), ['owner', 'crew', 'other']);
});

test('crew members are named demo people, not login accounts', () => {
  const jordan = crewBoard.members.find((m) => m.id === 'jordan');
  assert.equal(jordan.name, 'Jordan Hale');
  assert.match(jordan.access, /No login account/);
  assert.match(jordan.email, /@example\.com$/);
  const casey = crewBoard.members.find((m) => m.id === 'casey');
  assert.equal(casey.name, 'Casey (crew assistant)');
  assert.match(casey.access, /no login account/i);
  assert.ok(crewBoard.members.some((m) => m.id === 'alex'));
  assert.equal(casey.email, null);
  const caseyTasks = crewBoard.tasks.filter((t) => t.assignee === 'casey');
  const jordanTasks = crewBoard.tasks.filter((t) => t.assignee === 'jordan');
  const alexTasks = crewBoard.tasks.filter((t) => t.assignee === 'alex');
  assert.ok(caseyTasks.length >= 5);
  assert.ok(jordanTasks.length >= 5);
  assert.ok(alexTasks.length >= 3);
  for (const t of caseyTasks) assert.equal(t.previousAssignee, 'jordan', t.id);
  const memberIds = crewBoard.members.map((m) => m.id);
  for (const t of crewBoard.tasks) assert.ok(memberIds.includes(t.assignee), t.id);
});

test('every open crew task has an assignee, a source, and a next step', () => {
  for (const t of crewBoard.tasks.filter((x) => x.column !== 'done' && !x.done)) {
    assert.ok(t.assignee, `${t.id} assignee`);
    assert.ok(t.source && (t.source.date || t.source.subject), `${t.id} source`);
    assert.ok(t.nextStep, `${t.id} next step`);
  }
  const byId = Object.fromEntries(crewBoard.tasks.map((t) => [t.id, t]));
  assert.equal(byId['crew-insurance-confirm'].assignee, 'jordan');
  assert.equal(byId['crew-truck-photo'].assignee, 'jordan');
  assert.equal(byId['crew-invoice-drafts'].assignee, 'jordan');
  assert.equal(byId['crew-invoice-drafts'].due, '2026-12-06');
  assert.equal(byId['crew-capacity'].assignee, 'casey');
  assert.equal(byId['crew-capacity'].previousAssignee, 'jordan');
  assert.equal(byId['crew-truck-basics'].column, 'done');
});

test('assignee must be a board member and source needs a real date', () => {
  const base = { id: 'x', title: 'X', project: 'Forge Software', priority: 'low', due: null, column: 'todo' };
  const cols = [
    { key: 'todo', label: 'To do' }, { key: 'waiting', label: 'W' },
    { key: 'in_progress', label: 'P' }, { key: 'done', label: 'D' },
  ];
  const members = [{ id: 'alex', name: 'Alex Rivera' }];
  assert.throws(() => parseBoard({ version: 1, columns: cols, members, tasks: [{ ...base, assignee: 'nobody' }] }), /unknown member/i);
  assert.throws(() => parseBoard({ version: 1, columns: cols, members, tasks: [{ ...base, source: { kind: 'email', date: '2026-02-30', subject: 's' } }] }), /real calendar date/i);
  assert.throws(() => parseBoard({ version: 1, board: 'nope', columns: cols, tasks: [] }), /unknown board/i);
  const ok = parseBoard({ version: 1, columns: cols, members, tasks: [{ ...base, assignee: 'alex', nextStep: 'Do it', source: { kind: 'chat', date: '2026-11-28', subject: 'hi' } }] });
  assert.equal(ok.tasks[0].assignee, 'alex');
  assert.equal(ok.tasks[0].previousAssignee, null);
  assert.equal(ok.tasks[0].source.kind, 'chat');
  assert.throws(() => parseBoard({ version: 1, columns: cols, members, tasks: [{ ...base, assignee: 'alex', previousAssignee: 'nobody' }] }), /unknown member/i);
  const membersWithPrior = [{ id: 'alex', name: 'Alex Rivera' }, { id: 'jordan', name: 'Jordan Hale' }, { id: 'casey', name: 'Casey (crew assistant)' }];
  const moved = parseBoard({ version: 1, columns: cols, members: membersWithPrior, tasks: [{ ...base, assignee: 'casey', previousAssignee: 'jordan' }] });
  assert.equal(moved.tasks[0].assignee, 'casey');
  assert.equal(moved.tasks[0].previousAssignee, 'jordan');
});

test('Approve moves to Done, Kill moves to Done, Later moves to To do', () => {
  const task = board.tasks.find((t) => t.id === 'can-spam');
  const approved = applyAction(task, 'approved', '2026-11-21T17:00:00.000Z');
  assert.deepEqual(
    { column: approved.column, action: approved.action, actedAt: approved.actedAt },
    { column: 'done', action: 'approved', actedAt: '2026-11-21T17:00:00.000Z' },
  );
  const killed = applyAction(task, 'killed', '2026-11-21T17:00:00.000Z');
  assert.equal(killed.column, ACTION_RESULTS.killed.column);
  assert.equal(killed.action, 'killed');
  const later = applyAction(task, 'later', '2026-11-21T17:00:00.000Z');
  assert.equal(later.column, 'todo');
  assert.equal(later.action, 'later');
});

test('overlay persists decisions without editing the seed task', () => {
  const seed = board.tasks.find((t) => t.id === 'of-db');
  const updated = applyAction(seed, 'approved', '2026-11-21T18:00:00.000Z');
  const overlay = overlayFromTasks(board.tasks, board.tasks.map((t) => (t.id === seed.id ? updated : t)));
  assert.equal(overlay['of-db'].column, 'done');
  const merged = applyOverlay(board.tasks, overlay);
  assert.equal(merged.find((t) => t.id === 'of-db').column, 'done');
  assert.equal(board.tasks.find((t) => t.id === 'of-db').column, 'waiting');
});

test('parseOverlay ignores junk and keeps known patches', () => {
  assert.deepEqual(parseOverlay(null), {});
  assert.deepEqual(parseOverlay('[]'), {});
  const overlay = parseOverlay(JSON.stringify({
    'of-db': { column: 'done', action: 'approved', actedAt: '2026-11-21T18:00:00.000Z' },
    bad: { column: 'nope', action: 'maybe' },
  }));
  assert.equal(overlay['of-db'].action, 'approved');
  assert.equal(overlay.bad.column, undefined);
});

test('high priority and earlier due dates sort first; overdue is calendar-true', () => {
  const a = { title: 'B', priority: 'high', due: '2026-11-22' };
  const b = { title: 'A', priority: 'medium', due: '2026-11-20' };
  const c = { title: 'C', priority: 'high', due: null };
  const d = { title: 'A-early', priority: 'high', due: '2026-11-21' };
  const sorted = [a, b, c, d].sort(compareTasks);
  assert.deepEqual(sorted.map((t) => t.title), ['A-early', 'B', 'C', 'A']);
  assert.equal(isOverdue('2026-11-20', '2026-11-21'), true);
  assert.equal(isOverdue('2026-11-21', '2026-11-21'), false);
  assert.equal(isOverdue(null, '2026-11-21'), false);
  assert.ok(tasksInColumn(board.tasks, 'waiting').every((t) => t.column === 'waiting'));
});

test('invalid seed data is rejected', () => {
  assert.throws(() => parseBoard({ version: 1, tasks: [{ id: 'x', title: 'X', project: 'Other', priority: 'high', due: null, column: 'todo' }] }), /unknown project/i);
  assert.throws(() => parseBoard({ version: 0, tasks: [] }), /positive integer version/i);
  assert.throws(() => parseBoard({
    version: 1,
    columns: [
      { key: 'todo', label: 'To do' },
      { key: 'waiting', label: 'Waiting on owner' },
      { key: 'in_progress', label: 'In progress' },
      { key: 'done', label: 'Done' },
    ],
    tasks: [
      { id: 'dup', title: 'One', project: 'Forge Software', priority: 'low', due: '2026-02-30', column: 'todo' },
    ],
  }), /real calendar date/i);
});

test('seed tasks have https links, and carried-over waiting tasks keep their steps', () => {
  for (const b of allBoards) {
    for (const task of b.tasks) {
      for (const link of task.links) assert.match(link.href, /^https:\/\//);
    }
  }
  const byId = Object.fromEntries(board.tasks.map((t) => [t.id, t]));
  for (const id of ['ff-go-live', 'can-spam', 'lemon-squeezy', 'barnabas-live', 'archive-tom', 'of-db']) {
    assert.ok(byId[id].steps.length >= 2, id);
  }
  assert.ok(byId['ff-go-live'].links.some((l) => l.href.includes('feat-app-look-ux')));
});

test('done toggle moves to Done and back; notes stay on the task', () => {
  const task = board.tasks.find((t) => t.id === 'can-spam');
  const done = applyDone(task, true, '2026-11-21T19:00:00.000Z');
  assert.equal(done.done, true);
  assert.equal(done.column, 'done');
  assert.equal(done.previousColumn, 'waiting');
  const undone = applyDone(done, false, '2026-11-21T19:01:00.000Z');
  assert.equal(undone.done, false);
  assert.equal(undone.column, 'waiting');
  const noted = applyNotes(task, 'legal name: Example Owner LLC', '2026-11-21T19:02:00.000Z');
  assert.equal(noted.notes, 'legal name: Example Owner LLC');
  const overlay = overlayFromTasks(board.tasks, board.tasks.map((t) => (t.id === task.id ? noted : t)));
  assert.equal(overlay['can-spam'].notes, 'legal name: Example Owner LLC');
  const merged = mergeOverlays({ 'can-spam': { notes: 'old', actedAt: '2026-11-21T18:00:00.000Z' } }, overlay);
  assert.equal(merged['can-spam'].notes, 'legal name: Example Owner LLC');
  const exported = exportState([noted]);
  assert.equal(exported.tasks['can-spam'].notes, 'legal name: Example Owner LLC');
});

test('seed members use example.com emails and no real phone numbers', () => {
  for (const b of allBoards) {
    for (const member of b.members) {
      if (member.email) assert.match(member.email, /@example\.com$/);
      if (member.access) assert.doesNotMatch(member.access, /228-|363-1380/);
    }
  }
});
