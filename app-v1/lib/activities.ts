// Shared activity helpers (notes, tasks, logged calls/meetings).
// Lives here, not in a route file — Next.js route files may only export
// route handlers.
//
// Model:
// - activities are CRM timeline rows attached to at least one of
//   contact, company, deal, or ticket (enforced in validation AND by a
//   table CHECK), so a row always hangs off a real record.
// - kind is stored text: 'note' | 'task' | 'call' | 'meeting'.
// - Notes, calls, and meetings are logged records — no status, no due
//   date. A note requires a body; a call or meeting needs a title or a
//   body.
// - Tasks have status 'open' | 'done' and an optional due_at. Overdue
//   is COMPUTED at read time (open task + due_at in the past), never
//   stored — same pattern as O4 ticket SLA. No background job, no
//   scheduler, and nothing here sends email or SMS.
// - completed_at is set when a task is marked done and cleared when
//   reopened. Callers pass a clock instant in; this module does not
//   call Date.now itself so tests stay deterministic.
//
// SOW v2: this is record-keeping on CRM objects, not a second
// automation path. Sequences stay O5's job; activities never enroll,
// schedule, or send.
import { qOne } from './db';
import { parseSlaDue } from './tickets';
import { rejectNul } from './text-field.mjs';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ACTIVITY_KINDS = ['note', 'task', 'call', 'meeting'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const TASK_STATUSES = ['open', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type AssociationIds = {
  contact_id: string | null;
  company_id: string | null;
  deal_id: string | null;
  ticket_id: string | null;
};

export type ActivityFields = AssociationIds & {
  kind: ActivityKind;
  title: string | null;
  body: string | null;
  status: TaskStatus | null;
  due_at: string | null;
  assignee_id: string | null;
  completed_at: string | null;
};

export type ActivityResult = { ok: true; value: ActivityFields } | { ok: false; error: string };

export function isActivityKind(v: unknown): v is ActivityKind {
  return typeof v === 'string' && (ACTIVITY_KINDS as readonly string[]).includes(v);
}

export function isTaskStatus(v: unknown): v is TaskStatus {
  return typeof v === 'string' && (TASK_STATUSES as readonly string[]).includes(v);
}

export function trimOrNull(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  return t === '' ? null : t;
}

export type UuidResult = { ok: true; value: string | null } | { ok: false; error: string };

export function parseOptionalUuid(raw: unknown, label: string): UuidResult {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) {
    return { ok: false, error: `${label} malformed` };
  }
  return { ok: true, value: raw };
}

export function hasAssociation(ids: AssociationIds): boolean {
  return Boolean(ids.contact_id || ids.company_id || ids.deal_id || ids.ticket_id);
}

function parseAssociations(body: Record<string, unknown>): { ok: true; value: AssociationIds } | { ok: false; error: string } {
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

function finalizeByKind(
  kind: ActivityKind,
  title: string | null,
  bodyText: string | null,
  statusRaw: unknown,
  dueRaw: unknown,
  assignee_id: string | null,
  ids: AssociationIds,
  completedAt: string | null,
): ActivityResult {
  if (!hasAssociation(ids)) {
    return { ok: false, error: 'activity must link to a contact, company, deal, or ticket' };
  }
  if (kind === 'task') {
    if (!title) return { ok: false, error: 'task title required' };
    let status: TaskStatus = 'open';
    if (statusRaw !== undefined && statusRaw !== null && statusRaw !== '') {
      if (!isTaskStatus(statusRaw)) {
        return { ok: false, error: 'status must be open or done' };
      }
      status = statusRaw;
    }
    const due = parseSlaDue(dueRaw);
    if (!due.ok) return { ok: false, error: due.error.replace('sla_due_at', 'due_at') };
    return {
      ok: true,
      value: {
        kind,
        title,
        body: bodyText,
        status,
        due_at: due.value,
        assignee_id,
        completed_at: status === 'done' ? completedAt : null,
        ...ids,
      },
    };
  }
  if (statusRaw !== undefined && statusRaw !== null && statusRaw !== '') {
    return { ok: false, error: 'status is only valid on tasks' };
  }
  if (dueRaw !== undefined && dueRaw !== null && dueRaw !== '') {
    return { ok: false, error: 'due_at is only valid on tasks' };
  }
  if (kind === 'note' && !bodyText) {
    return { ok: false, error: 'note body required' };
  }
  if ((kind === 'call' || kind === 'meeting') && !title && !bodyText) {
    return { ok: false, error: `${kind} needs a title or body` };
  }
  return {
    ok: true,
    value: {
      kind,
      title,
      body: bodyText,
      status: null,
      due_at: null,
      assignee_id,
      completed_at: null,
      ...ids,
    },
  };
}

// nowIso is used only when a task is (or becomes) done and has no
// completed_at yet. Tests pass a fixed instant; routes pass new Date().toISOString().
function requireObject(body: unknown): ActivityResult | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'JSON object required' };
  }
  return null;
}

function rejectText(body: Record<string, unknown>, keys: Array<['title' | 'body', string]>): ActivityResult | null {
  for (const [key, label] of keys) {
    if (key in body) {
      const bad = rejectNul(body[key], label);
      if (bad) return bad;
    }
  }
  return null;
}

export function validateActivityCreate(
  body: Record<string, unknown>,
  nowIso: string,
): ActivityResult {
  const obj = requireObject(body);
  if (obj) return obj;
  const text = rejectText(body, [['title', 'title'], ['body', 'body']]);
  if (text) return text;
  if (!isActivityKind(body.kind)) {
    return { ok: false, error: 'kind must be note, task, call, or meeting' };
  }
  const ids = parseAssociations(body);
  if (!ids.ok) return ids;
  const assignee = parseOptionalUuid(body.assignee_id, 'assignee_id');
  if (!assignee.ok) return assignee;
  const doneAlready = body.status === 'done';
  return finalizeByKind(
    body.kind,
    trimOrNull(body.title),
    trimOrNull(body.body),
    body.status,
    body.due_at,
    assignee.value,
    ids.value,
    doneAlready ? nowIso : null,
  );
}

export function validateActivityPatch(
  existing: ActivityFields,
  body: Record<string, unknown>,
  nowIso: string,
): ActivityResult {
  const obj = requireObject(body);
  if (obj) return obj;
  const text = rejectText(body, [['title', 'title'], ['body', 'body']]);
  if (text) return text;
  const kind = 'kind' in body ? body.kind : existing.kind;
  if (!isActivityKind(kind)) {
    return { ok: false, error: 'kind must be note, task, call, or meeting' };
  }
  const assocSrc: Record<string, unknown> = {
    contact_id: 'contact_id' in body ? body.contact_id : existing.contact_id,
    company_id: 'company_id' in body ? body.company_id : existing.company_id,
    deal_id: 'deal_id' in body ? body.deal_id : existing.deal_id,
    ticket_id: 'ticket_id' in body ? body.ticket_id : existing.ticket_id,
  };
  const ids = parseAssociations(assocSrc);
  if (!ids.ok) return ids;
  const assignee = 'assignee_id' in body
    ? parseOptionalUuid(body.assignee_id, 'assignee_id')
    : { ok: true as const, value: existing.assignee_id };
  if (!assignee.ok) return assignee;
  const title = 'title' in body ? trimOrNull(body.title) : existing.title;
  const bodyText = 'body' in body ? trimOrNull(body.body) : existing.body;
  // Changing kind away from task must drop status/due unless the caller
  // explicitly sent them (in which case finalizeByKind 400s).
  const statusRaw = kind === 'task'
    ? ('status' in body ? body.status : existing.status)
    : ('status' in body ? body.status : null);
  const dueRaw = kind === 'task'
    ? ('due_at' in body ? body.due_at : existing.due_at)
    : ('due_at' in body ? body.due_at : null);
  const alreadyDone = existing.status === 'done' && existing.completed_at
    ? existing.completed_at
    : nowIso;
  return finalizeByKind(
    kind,
    title,
    bodyText,
    statusRaw,
    dueRaw,
    assignee.value,
    ids.value,
    alreadyDone,
  );
}

export async function resolveActivityRef(
  table: 'contacts' | 'companies' | 'deals' | 'tickets',
  raw: string | null,
  label: string,
): Promise<{ ok: true; value: string | null } | { ok: false; error: string }> {
  if (raw === null) return { ok: true, value: null };
  const row = await qOne(`SELECT id FROM ${table} WHERE id = $1`, [raw]);
  if (!row) return { ok: false, error: `unknown ${label}: ${raw}` };
  return { ok: true, value: raw };
}

export async function resolveActivityLinks(fields: ActivityFields): Promise<ActivityResult> {
  const checks: Array<Promise<{ ok: true; value: string | null } | { ok: false; error: string }>> = [
    resolveActivityRef('contacts', fields.contact_id, 'contact_id'),
    resolveActivityRef('companies', fields.company_id, 'company_id'),
    resolveActivityRef('deals', fields.deal_id, 'deal_id'),
    resolveActivityRef('tickets', fields.ticket_id, 'ticket_id'),
    resolveActivityRef('contacts', fields.assignee_id, 'assignee_id'),
  ];
  const results = await Promise.all(checks);
  for (const r of results) {
    if (!r.ok) return r;
  }
  return { ok: true, value: fields };
}

// Shared activity SELECT: joins record names and computes is_overdue in
// SQL so the API and the workspace list cannot drift on what "overdue"
// means. Closed tasks are never overdue, even if due_at is in the past.
export const ACTIVITY_SELECT = `SELECT a.id, a.kind, a.title, a.body, a.status, a.due_at, a.completed_at,
  a.contact_id, a.company_id, a.deal_id, a.ticket_id, a.assignee_id, a.created_at,
  (a.kind = 'task' AND a.status = 'open' AND a.due_at IS NOT NULL AND a.due_at < now()) AS is_overdue,
  c.display_name AS contact_name, co.name AS company_name, d.name AS deal_name,
  t.title AS ticket_title, asg.display_name AS assignee_name
  FROM activities a
  LEFT JOIN contacts c ON c.id = a.contact_id
  LEFT JOIN companies co ON co.id = a.company_id
  LEFT JOIN deals d ON d.id = a.deal_id
  LEFT JOIN tickets t ON t.id = a.ticket_id
  LEFT JOIN contacts asg ON asg.id = a.assignee_id`;
