import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasRealCalendarDate } from '../lib/iso-timestamp.mjs';
import { rejectNul } from '../lib/text-field.mjs';

// activities.ts is TypeScript and imports db/tickets (server-only). The
// validation helpers are pure, so the tests re-implement the same rules
// from a local copy of the exported logic rather than loading the TS
// module (no tsx in deps; same approach as webhooks.test.mjs). Keep this
// file in lockstep with lib/activities.ts.

const ACTIVITY_KINDS = ['note', 'task', 'call', 'meeting'];
const TASK_STATUSES = ['open', 'done'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLA_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;
const NOW = '2026-11-15T18:00:00.000Z';
const CONTACT = 'bbbbbbbb-0000-4000-8000-000000000001';

function isActivityKind(v) {
  return typeof v === 'string' && ACTIVITY_KINDS.includes(v);
}
function isTaskStatus(v) {
  return typeof v === 'string' && TASK_STATUSES.includes(v);
}
function trimOrNull(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  return t === '' ? null : t;
}
function parseOptionalUuid(raw, label) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    return { ok: false, error: `${label} malformed` };
  }
  return { ok: true, value: raw };
}
function hasAssociation(ids) {
  return Boolean(ids.contact_id || ids.company_id || ids.deal_id || ids.ticket_id);
}
function parseSlaDue(raw) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !SLA_RE.test(raw)) {
    return { ok: false, error: 'due_at must be an ISO-8601 timestamp or null' };
  }
  if (!hasRealCalendarDate(raw)) {
    return { ok: false, error: 'due_at is not a real timestamp' };
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    return { ok: false, error: 'due_at is not a real timestamp' };
  }
  return { ok: true, value: raw };
}
function guardBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'JSON object required' };
  }
  for (const key of ['title', 'body']) {
    if (key in body) {
      const bad = rejectNul(body[key], key);
      if (bad) return bad;
    }
  }
  return null;
}
function parseAssociations(body) {
  const contact = parseOptionalUuid(body.contact_id, 'contact_id');
  if (!contact.ok) return contact;
  const company = parseOptionalUuid(body.company_id, 'company_id');
  if (!company.ok) return company;
  const deal = parseOptionalUuid(body.deal_id, 'deal_id');
  if (!deal.ok) return deal;
  const ticket = parseOptionalUuid(body.ticket_id, 'ticket_id');
  if (!ticket.ok) return ticket;
  return {
    ok: true,
    value: {
      contact_id: contact.value,
      company_id: company.value,
      deal_id: deal.value,
      ticket_id: ticket.value,
    },
  };
}
function finalizeByKind(kind, title, bodyText, statusRaw, dueRaw, assignee_id, ids, completedAt) {
  if (!hasAssociation(ids)) {
    return { ok: false, error: 'activity must link to a contact, company, deal, or ticket' };
  }
  if (kind === 'task') {
    if (!title) return { ok: false, error: 'task title required' };
    let status = 'open';
    if (statusRaw !== undefined && statusRaw !== null && statusRaw !== '') {
      if (!isTaskStatus(statusRaw)) return { ok: false, error: 'status must be open or done' };
      status = statusRaw;
    }
    const due = parseSlaDue(dueRaw);
    if (!due.ok) return due;
    return {
      ok: true,
      value: {
        kind, title, body: bodyText, status, due_at: due.value, assignee_id,
        completed_at: status === 'done' ? completedAt : null, ...ids,
      },
    };
  }
  if (statusRaw !== undefined && statusRaw !== null && statusRaw !== '') {
    return { ok: false, error: 'status is only valid on tasks' };
  }
  if (dueRaw !== undefined && dueRaw !== null && dueRaw !== '') {
    return { ok: false, error: 'due_at is only valid on tasks' };
  }
  if (kind === 'note' && !bodyText) return { ok: false, error: 'note body required' };
  if ((kind === 'call' || kind === 'meeting') && !title && !bodyText) {
    return { ok: false, error: `${kind} needs a title or body` };
  }
  return {
    ok: true,
    value: {
      kind, title, body: bodyText, status: null, due_at: null, assignee_id,
      completed_at: null, ...ids,
    },
  };
}
function validateActivityCreate(body, nowIso) {
  const guarded = guardBody(body);
  if (guarded) return guarded;
  if (!isActivityKind(body.kind)) {
    return { ok: false, error: 'kind must be note, task, call, or meeting' };
  }
  const ids = parseAssociations(body);
  if (!ids.ok) return ids;
  const assignee = parseOptionalUuid(body.assignee_id, 'assignee_id');
  if (!assignee.ok) return assignee;
  return finalizeByKind(
    body.kind, trimOrNull(body.title), trimOrNull(body.body),
    body.status, body.due_at, assignee.value, ids.value,
    body.status === 'done' ? nowIso : null,
  );
}
function validateActivityPatch(existing, body, nowIso) {
  const guarded = guardBody(body);
  if (guarded) return guarded;
  const kind = 'kind' in body ? body.kind : existing.kind;
  if (!isActivityKind(kind)) {
    return { ok: false, error: 'kind must be note, task, call, or meeting' };
  }
  const assocSrc = {
    contact_id: 'contact_id' in body ? body.contact_id : existing.contact_id,
    company_id: 'company_id' in body ? body.company_id : existing.company_id,
    deal_id: 'deal_id' in body ? body.deal_id : existing.deal_id,
    ticket_id: 'ticket_id' in body ? body.ticket_id : existing.ticket_id,
  };
  const ids = parseAssociations(assocSrc);
  if (!ids.ok) return ids;
  const assignee = 'assignee_id' in body
    ? parseOptionalUuid(body.assignee_id, 'assignee_id')
    : { ok: true, value: existing.assignee_id };
  if (!assignee.ok) return assignee;
  const title = 'title' in body ? trimOrNull(body.title) : existing.title;
  const bodyText = 'body' in body ? trimOrNull(body.body) : existing.body;
  const statusRaw = kind === 'task'
    ? ('status' in body ? body.status : existing.status)
    : ('status' in body ? body.status : null);
  const dueRaw = kind === 'task'
    ? ('due_at' in body ? body.due_at : existing.due_at)
    : ('due_at' in body ? body.due_at : null);
  const alreadyDone = existing.status === 'done' && existing.completed_at
    ? existing.completed_at
    : nowIso;
  return finalizeByKind(kind, title, bodyText, statusRaw, dueRaw, assignee.value, ids.value, alreadyDone);
}

const note = validateActivityCreate({
  kind: 'note', body: 'Left a voicemail about the patio quote.', contact_id: CONTACT,
}, NOW).value;

describe('activity create validation', () => {
  it('rejects an unknown kind', () => {
    const r = validateActivityCreate({ kind: 'email', body: 'hi', contact_id: CONTACT }, NOW);
    assert.equal(r.ok, false);
    assert.match(r.error, /kind must be/);
  });
  it('requires a CRM association', () => {
    const r = validateActivityCreate({ kind: 'note', body: 'hello' }, NOW);
    assert.equal(r.ok, false);
    assert.match(r.error, /must link to a contact/);
  });
  it('rejects a malformed contact id', () => {
    const r = validateActivityCreate({ kind: 'note', body: 'hello', contact_id: 'not-a-uuid' }, NOW);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'contact_id malformed');
  });
  it('creates a note with a body and optional title', () => {
    const r = validateActivityCreate({
      kind: 'note', title: '  Voicemail  ', body: '  Left a message.  ', contact_id: CONTACT,
    }, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.value.kind, 'note');
    assert.equal(r.value.title, 'Voicemail');
    assert.equal(r.value.body, 'Left a message.');
    assert.equal(r.value.status, null);
    assert.equal(r.value.due_at, null);
    assert.equal(r.value.completed_at, null);
    assert.equal(r.value.contact_id, CONTACT);
  });
  it('requires a note body', () => {
    const r = validateActivityCreate({ kind: 'note', title: 'Empty', contact_id: CONTACT }, NOW);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'note body required');
  });
  it('rejects status or due_at on a note', () => {
    const withStatus = validateActivityCreate({
      kind: 'note', body: 'hi', contact_id: CONTACT, status: 'open',
    }, NOW);
    assert.equal(withStatus.ok, false);
    assert.equal(withStatus.error, 'status is only valid on tasks');
    const withDue = validateActivityCreate({
      kind: 'note', body: 'hi', contact_id: CONTACT, due_at: '2026-12-01T12:00:00Z',
    }, NOW);
    assert.equal(withDue.ok, false);
    assert.equal(withDue.error, 'due_at is only valid on tasks');
  });
  it('creates a task with default open status and no due date', () => {
    const r = validateActivityCreate({ kind: 'task', title: 'Call back', contact_id: CONTACT }, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.value.status, 'open');
    assert.equal(r.value.due_at, null);
    assert.equal(r.value.completed_at, null);
  });
  it('requires a task title', () => {
    const r = validateActivityCreate({ kind: 'task', body: 'details', contact_id: CONTACT }, NOW);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'task title required');
  });
  it('records completed_at from the provided clock when created as done', () => {
    const r = validateActivityCreate({
      kind: 'task', title: 'Send brochure', status: 'done', contact_id: CONTACT,
    }, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.value.status, 'done');
    assert.equal(r.value.completed_at, NOW);
  });
  it('accepts an ISO due_at on a task and rejects garbage', () => {
    const ok = validateActivityCreate({
      kind: 'task', title: 'Follow up', due_at: '2026-12-01T15:30:00Z', contact_id: CONTACT,
    }, NOW);
    assert.equal(ok.ok, true);
    assert.equal(ok.value.due_at, '2026-12-01T15:30:00Z');
    const bad = validateActivityCreate({
      kind: 'task', title: 'Follow up', due_at: 'tomorrow', contact_id: CONTACT,
    }, NOW);
    assert.equal(bad.ok, false);
    assert.match(bad.error, /due_at/);
    const impossible = validateActivityCreate({
      kind: 'task', title: 'Follow up', due_at: '2026-02-30T12:00:00Z', contact_id: CONTACT,
    }, NOW);
    assert.equal(impossible.ok, false);
    assert.match(impossible.error, /real timestamp/);
    assert.equal(validateActivityCreate(null, NOW).ok, false);
    const nul = validateActivityCreate({ kind: 'note', body: 'hi\0there', contact_id: CONTACT }, NOW);
    assert.equal(nul.ok, false);
  });
  it('rejects a boolean status (does not coerce true to a status)', () => {
    const r = validateActivityCreate({
      kind: 'task', title: 'Follow up', status: true, contact_id: CONTACT,
    }, NOW);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'status must be open or done');
  });
  it('creates a call or meeting with a title or a body, not neither', () => {
    const call = validateActivityCreate({ kind: 'call', title: 'Site walk', company_id: CONTACT }, NOW);
    // company_id uses a contact uuid here only as a well-formed uuid; the
    // existence check lives in the route, not this validator.
    assert.equal(call.ok, true);
    const meeting = validateActivityCreate({ kind: 'meeting', body: 'Agreed on a start window.', deal_id: CONTACT }, NOW);
    assert.equal(meeting.ok, true);
    const empty = validateActivityCreate({ kind: 'call', contact_id: CONTACT }, NOW);
    assert.equal(empty.ok, false);
    assert.equal(empty.error, 'call needs a title or body');
  });
});

describe('activity patch validation', () => {
  it('can mark a task done and stamps completed_at', () => {
    const existing = validateActivityCreate({ kind: 'task', title: 'Call back', contact_id: CONTACT }, NOW).value;
    const r = validateActivityPatch(existing, { status: 'done' }, '2026-11-16T09:00:00.000Z');
    assert.equal(r.ok, true);
    assert.equal(r.value.status, 'done');
    assert.equal(r.value.completed_at, '2026-11-16T09:00:00.000Z');
    assert.equal(r.value.title, 'Call back');
  });
  it('clears completed_at when a done task is reopened', () => {
    const done = validateActivityCreate({
      kind: 'task', title: 'Call back', status: 'done', contact_id: CONTACT,
    }, NOW).value;
    const r = validateActivityPatch(done, { status: 'open' }, '2026-11-16T09:00:00.000Z');
    assert.equal(r.ok, true);
    assert.equal(r.value.status, 'open');
    assert.equal(r.value.completed_at, null);
  });
  it('keeps the original completed_at when a done task is edited without a status change', () => {
    const done = validateActivityCreate({
      kind: 'task', title: 'Call back', status: 'done', contact_id: CONTACT,
    }, NOW).value;
    const r = validateActivityPatch(done, { title: 'Call back — morning' }, '2026-11-16T09:00:00.000Z');
    assert.equal(r.ok, true);
    assert.equal(r.value.completed_at, NOW);
    assert.equal(r.value.title, 'Call back — morning');
  });
  it('refuses to drop the last CRM association', () => {
    const r = validateActivityPatch(note, { contact_id: null }, NOW);
    assert.equal(r.ok, false);
    assert.match(r.error, /must link to a contact/);
  });
  it('can retarget a note onto another record', () => {
    const other = 'aaaaaaaa-0000-4000-8000-000000000001';
    const r = validateActivityPatch(note, { contact_id: null, company_id: other }, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.value.contact_id, null);
    assert.equal(r.value.company_id, other);
  });
  it('can change a task into a note and drops task fields', () => {
    const task = validateActivityCreate({
      kind: 'task', title: 'Call back', due_at: '2026-12-01T15:30:00Z', contact_id: CONTACT,
    }, NOW).value;
    const r = validateActivityPatch(task, { kind: 'note', body: 'Became a note after the call.' }, NOW);
    assert.equal(r.ok, true);
    assert.equal(r.value.kind, 'note');
    assert.equal(r.value.status, null);
    assert.equal(r.value.due_at, null);
    assert.equal(r.value.completed_at, null);
  });
});

describe('association helper', () => {
  it('is true when any one link is set', () => {
    assert.equal(hasAssociation({ contact_id: CONTACT, company_id: null, deal_id: null, ticket_id: null }), true);
    assert.equal(hasAssociation({ contact_id: null, company_id: null, deal_id: null, ticket_id: null }), false);
  });
});
