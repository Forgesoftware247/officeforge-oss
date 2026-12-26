// My Tasks board store.
//
// Seed: committed JSON at ../data/my-tasks.json. Owner decisions, done
// toggles, and notes are stored in the browser (localStorage) and, when
// the preview is authenticated, also on a private Vercel Blob / Edge
// Config store — never in the field app's database.
//
// DB seam: when a dedicated office database exists, replace
// applyOverlay / overlayFromTasks with a Postgres adapter that implements
// the same task shape. Do not point this board at another product's
// database. This feature ships no migrations and never imports lib/db.

export const COLUMN_KEYS = ['todo', 'waiting', 'in_progress', 'done'];
export const DEFAULT_COLUMNS = [
  { key: 'todo', label: 'To do' },
  { key: 'waiting', label: 'Waiting on owner' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'done', label: 'Done' },
];
export const PROJECTS = [
  'Forge Software',
  'Harbor Lawn Care',
  'Forge Inventions',
  'Sites & Links',
];
export const PRIORITIES = ['high', 'medium', 'low'];
// Boards are separate seed files that share one overlay store, so task ids
// must be unique across all boards.
export const BOARDS = [
  { key: 'owner', path: '/tasks', label: 'Owner' },
  { key: 'crew', path: '/tasks/crew', label: 'Harbor Lawn Care' },
  { key: 'other', path: '/tasks/other', label: 'Other businesses' },
];
export const BOARD_KEYS = BOARDS.map((b) => b.key);
export const SOURCE_KINDS = ['email', 'chat', 'call', 'repo'];
export const ACTIONS = ['approved', 'killed', 'later'];
export const OVERLAY_STORAGE_KEY = 'officeforge.my-tasks.overlay.v1';
export const MAX_NOTE_LENGTH = 4000;

export const ACTION_RESULTS = {
  approved: { column: 'done', action: 'approved' },
  killed: { column: 'done', action: 'killed' },
  later: { column: 'todo', action: 'later' },
};

export const EDGE_CONFIG_ID = 'ecfg_example_officeforge_demo';
export const EDGE_CONFIG_SLUG = 'officeforge-my-tasks';
export const BLOB_STORE_ID = 'store_example_officeforge_demo';

export function parseBoard(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('My Tasks seed must be an object');
  }
  const version = Number(raw.version);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error('My Tasks seed needs a positive integer version');
  }
  const boardKey = raw.board == null || raw.board === '' ? 'owner' : raw.board;
  if (!BOARD_KEYS.includes(boardKey)) throw new Error(`Unknown board: ${boardKey}`);
  const members = parseMembers(raw.members);
  const memberIds = members.map((m) => m.id);
  const columns = Array.isArray(raw.columns) && raw.columns.length
    ? raw.columns.map(parseColumn)
    : DEFAULT_COLUMNS.slice();
  const columnKeys = columns.map((c) => c.key);
  for (const key of COLUMN_KEYS) {
    if (!columnKeys.includes(key)) {
      throw new Error(`My Tasks seed is missing column "${key}"`);
    }
  }
  if (!Array.isArray(raw.tasks)) throw new Error('My Tasks seed needs a tasks array');
  const seen = new Set();
  const tasks = raw.tasks.map((row, i) => {
    const task = parseTask(row, columnKeys, i, memberIds);
    if (seen.has(task.id)) throw new Error(`Duplicate My Tasks id: ${task.id}`);
    seen.add(task.id);
    return task;
  });
  return {
    board: boardKey,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'My Tasks',
    members,
    version,
    updated: typeof raw.updated === 'string' ? raw.updated : null,
    source: typeof raw.source === 'string' ? raw.source : null,
    note: typeof raw.note === 'string' ? raw.note : null,
    columns,
    projects: PROJECTS.slice(),
    tasks,
  };
}

// Members are names on a board, not login accounts. Nobody signs in as a
// member; the demo passcode gate is the only access control. A member id
// can be used as a task assignee.
function parseMembers(raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error('My Tasks members must be an array');
  const seen = new Set();
  return raw.map((row, i) => {
    if (!row || typeof row !== 'object') throw new Error(`Member ${i} is invalid`);
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(`Member ${i} needs a kebab-case id`);
    if (seen.has(id)) throw new Error(`Duplicate member id: ${id}`);
    seen.add(id);
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name) throw new Error(`Member ${id} needs a name`);
    return {
      id,
      name,
      role: typeof row.role === 'string' && row.role.trim() ? row.role.trim() : null,
      email: typeof row.email === 'string' && row.email.trim() ? row.email.trim() : null,
      access: typeof row.access === 'string' && row.access.trim() ? row.access.trim() : null,
    };
  });
}

function parseSource(raw, id) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`Task ${id} source must be an object`);
  const kind = raw.kind == null ? 'email' : raw.kind;
  if (!SOURCE_KINDS.includes(kind)) throw new Error(`Task ${id} has an unknown source kind: ${kind}`);
  const date = parseDue(raw.date, id);
  const subject = typeof raw.subject === 'string' && raw.subject.trim() ? raw.subject.trim() : null;
  if (!date && !subject) return null;
  return { kind, date, subject };
}

function parseColumn(row, i) {
  if (!row || typeof row !== 'object') throw new Error(`Column ${i} is invalid`);
  if (!COLUMN_KEYS.includes(row.key)) throw new Error(`Unknown column key: ${row.key}`);
  if (typeof row.label !== 'string' || !row.label.trim()) {
    throw new Error(`Column ${row.key} needs a label`);
  }
  return { key: row.key, label: row.label.trim() };
}

function parseTask(row, columnKeys, i, memberIds = []) {
  if (!row || typeof row !== 'object') throw new Error(`Task ${i} is invalid`);
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
    throw new Error(`Task ${i} needs a kebab-case id`);
  }
  const title = typeof row.title === 'string' ? row.title.trim() : '';
  if (!title) throw new Error(`Task ${id} needs a title`);
  if (!PROJECTS.includes(row.project)) {
    throw new Error(`Task ${id} has an unknown project: ${row.project}`);
  }
  if (!PRIORITIES.includes(row.priority)) {
    throw new Error(`Task ${id} has an unknown priority: ${row.priority}`);
  }
  if (!columnKeys.includes(row.column)) {
    throw new Error(`Task ${id} has an unknown column: ${row.column}`);
  }
  const due = parseDue(row.due, id);
  const links = parseLinks(row, id);
  const steps = parseSteps(row, id);
  const assignee = row.assignee == null || row.assignee === '' ? null : row.assignee;
  if (assignee && memberIds.length && !memberIds.includes(assignee)) {
    throw new Error(`Task ${id} is assigned to an unknown member: ${assignee}`);
  }
  const previousAssignee = row.previousAssignee == null || row.previousAssignee === '' ? null : row.previousAssignee;
  if (previousAssignee && memberIds.length && !memberIds.includes(previousAssignee)) {
    throw new Error(`Task ${id} previousAssignee is an unknown member: ${previousAssignee}`);
  }
  const source = parseSource(row.source, id);
  const action = row.action == null || row.action === '' ? null : row.action;
  if (action && !ACTIONS.includes(action)) {
    throw new Error(`Task ${id} has an unknown action: ${action}`);
  }
  return {
    id,
    title,
    detail: typeof row.detail === 'string' && row.detail.trim() ? row.detail.trim() : null,
    project: row.project,
    priority: row.priority,
    due,
    column: row.column,
    links,
    steps,
    assignee,
    previousAssignee,
    source,
    nextStep: typeof row.nextStep === 'string' && row.nextStep.trim() ? row.nextStep.trim() : null,
    link: links[0]?.href ?? null,
    linkLabel: links[0]?.label ?? null,
    action,
    actedAt: typeof row.actedAt === 'string' && row.actedAt.trim() ? row.actedAt.trim() : null,
    done: row.done === true,
    notes: typeof row.notes === 'string' ? row.notes.slice(0, MAX_NOTE_LENGTH) : '',
    previousColumn: COLUMN_KEYS.includes(row.previousColumn) ? row.previousColumn : null,
  };
}

function parseDue(raw, id) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new Error(`Task ${id} due must be YYYY-MM-DD or null`);
  }
  const [y, m, d] = raw.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(`Task ${id} due is not a real calendar date`);
  }
  return raw;
}

function parseLinkHref(raw, id) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new Error(`Task ${id} link must be a string or null`);
  if (!/^https:\/\//.test(raw)) throw new Error(`Task ${id} link must be an https URL`);
  return raw;
}

function parseLinks(row, id) {
  const links = [];
  if (Array.isArray(row.links)) {
    row.links.forEach((item, i) => {
      if (!item || typeof item !== 'object') throw new Error(`Task ${id} link ${i} is invalid`);
      const href = parseLinkHref(item.href, id);
      if (!href) throw new Error(`Task ${id} link ${i} needs an https href`);
      const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : href;
      links.push({ label, href });
    });
  }
  const legacy = parseLinkHref(row.link, id);
  if (legacy && !links.some((l) => l.href === legacy)) {
    const label = typeof row.linkLabel === 'string' && row.linkLabel.trim() ? row.linkLabel.trim() : 'Open link';
    links.unshift({ label, href: legacy });
  }
  return links;
}

function parseSteps(row, id) {
  if (row.steps == null) return [];
  if (!Array.isArray(row.steps)) throw new Error(`Task ${id} steps must be an array`);
  return row.steps.map((step, i) => {
    if (typeof step !== 'string' || !step.trim()) {
      throw new Error(`Task ${id} step ${i + 1} must be text`);
    }
    return step.trim();
  });
}

export function applyAction(task, action, actedAt) {
  const result = ACTION_RESULTS[action];
  if (!result) throw new Error(`Unknown action: ${action}`);
  const previousColumn = task.column === result.column ? task.previousColumn : task.column;
  const done = action === 'approved' || action === 'killed' ? true : false;
  return { ...task, column: result.column, action: result.action, actedAt, previousColumn, done };
}

export function applyDone(task, done, actedAt) {
  if (done) {
    const previousColumn = task.column === 'done' ? task.previousColumn : task.column;
    return { ...task, done: true, column: 'done', previousColumn, actedAt };
  }
  const restore = COLUMN_KEYS.includes(task.previousColumn) && task.previousColumn !== 'done'
    ? task.previousColumn
    : 'todo';
  return { ...task, done: false, column: restore, actedAt };
}

export function applyNotes(task, notes, actedAt) {
  const text = typeof notes === 'string' ? notes.slice(0, MAX_NOTE_LENGTH) : '';
  return { ...task, notes: text, actedAt };
}

export function applyOverlay(tasks, overlay) {
  if (!overlay || typeof overlay !== 'object') return tasks.map((t) => ({ ...t }));
  return tasks.map((task) => {
    const patch = overlay[task.id];
    if (!patch || typeof patch !== 'object') return { ...task };
    const next = { ...task };
    if (COLUMN_KEYS.includes(patch.column)) next.column = patch.column;
    if (patch.action === null || ACTIONS.includes(patch.action)) next.action = patch.action;
    if (typeof patch.actedAt === 'string' && patch.actedAt.trim()) next.actedAt = patch.actedAt.trim();
    if (typeof patch.done === 'boolean') next.done = patch.done;
    if (typeof patch.notes === 'string') next.notes = patch.notes.slice(0, MAX_NOTE_LENGTH);
    if (COLUMN_KEYS.includes(patch.previousColumn) || patch.previousColumn === null) {
      next.previousColumn = patch.previousColumn;
    }
    return next;
  });
}

function entryFor(task) {
  return {
    column: task.column,
    action: task.action ?? null,
    actedAt: task.actedAt ?? null,
    done: task.done === true,
    notes: typeof task.notes === 'string' ? task.notes : '',
    previousColumn: task.previousColumn ?? null,
  };
}

function seedEntry(seed) {
  return {
    column: seed.column,
    action: seed.action ?? null,
    actedAt: seed.actedAt ?? null,
    done: seed.done === true,
    notes: typeof seed.notes === 'string' ? seed.notes : '',
    previousColumn: seed.previousColumn ?? null,
  };
}

export function overlayFromTasks(seedTasks, currentTasks) {
  const seedById = new Map(seedTasks.map((t) => [t.id, t]));
  const overlay = {};
  for (const task of currentTasks) {
    const seed = seedById.get(task.id);
    if (!seed) continue;
    const current = entryFor(task);
    const base = seedEntry(seed);
    if (JSON.stringify(current) !== JSON.stringify(base)) overlay[task.id] = current;
  }
  return overlay;
}

export function mergeOverlays(base, incoming) {
  const out = { ...parseOverlay(base) };
  const next = parseOverlay(incoming);
  for (const [id, patch] of Object.entries(next)) {
    const prev = out[id] || {};
    const prevAt = Date.parse(prev.actedAt || '') || 0;
    const nextAt = Date.parse(patch.actedAt || '') || 0;
    if (!out[id] || nextAt >= prevAt) out[id] = { ...prev, ...patch };
  }
  return out;
}

export function tasksInColumn(tasks, columnKey) {
  return tasks
    .filter((t) => t.column === columnKey)
    .slice()
    .sort(compareTasks);
}

export function compareTasks(a, b) {
  const pri = { high: 0, medium: 1, low: 2 };
  const pa = pri[a.priority] ?? 9;
  const pb = pri[b.priority] ?? 9;
  if (pa !== pb) return pa - pb;
  if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
  if (a.due && !b.due) return -1;
  if (!a.due && b.due) return 1;
  return a.title.localeCompare(b.title);
}

export function isOverdue(due, today) {
  if (!due) return false;
  return due < today;
}

export function actionLabel(action) {
  if (action === 'approved') return 'Approved';
  if (action === 'killed') return 'Killed';
  if (action === 'later') return 'Later';
  return null;
}

export function formatDue(due, today) {
  if (!due) return null;
  const overdue = isOverdue(due, today);
  return { text: due, overdue };
}

export function parseOverlay(raw) {
  if (raw == null || raw === '') return {};
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const overlay = {};
  for (const [id, patch] of Object.entries(data)) {
    if (!patch || typeof patch !== 'object') continue;
    overlay[id] = {
      column: COLUMN_KEYS.includes(patch.column) ? patch.column : undefined,
      action: patch.action === null || ACTIONS.includes(patch.action) ? patch.action : undefined,
      actedAt: typeof patch.actedAt === 'string' ? patch.actedAt : null,
      done: typeof patch.done === 'boolean' ? patch.done : undefined,
      notes: typeof patch.notes === 'string' ? patch.notes.slice(0, MAX_NOTE_LENGTH) : undefined,
      previousColumn: COLUMN_KEYS.includes(patch.previousColumn) ? patch.previousColumn : undefined,
    };
  }
  return overlay;
}

export function exportState(tasks, meta = {}) {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    ...meta,
    tasks: Object.fromEntries(tasks.map((t) => [t.id, {
      title: t.title,
      done: t.done === true,
      notes: t.notes || '',
      column: t.column,
      action: t.action ?? null,
      actedAt: t.actedAt ?? null,
    }])),
  };
}
