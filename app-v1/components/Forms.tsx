'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SafeDeleteButton, SAFE_DELETE_ON } from '@/components/SafeDeleteButton';
import { stepLabel } from '@/lib/safe-delete.mjs';
import { dollarsToCents } from '@/lib/money.mjs';

export function CompanyForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/companies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, phone: phone || null, website: website || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Company added.' : (data.error ?? 'Could not add company.'));
    if (res.ok) { setName(''); setPhone(''); setWebsite(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Company name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" required style={{ padding: 8 }} />
      <input aria-label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" style={{ padding: 8 }} />
      <input aria-label="Website (optional)" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website (optional)" style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add company</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function DealForm({ companies }: { companies: { id: string; name: string }[] }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [company_id, setCompanyId] = useState('');
  const [amount, setAmount] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const amount_cents = amount.trim() === '' ? null : dollarsToCents(amount);
    if (amount_cents !== null && !Number.isFinite(amount_cents)) {
      setMsg('Amount must be a non-negative dollar figure.');
      return;
    }
    const res = await fetch('/api/deals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, company_id: company_id || null, amount_cents }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Deal added.' : (data.error ?? 'Could not add deal.'));
    if (res.ok) { setName(''); setCompanyId(''); setAmount(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Deal name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Deal name" required style={{ padding: 8 }} />
      <select aria-label="Company" value={company_id} onChange={(e) => setCompanyId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No company</option>
        {companies.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
      </select>
      <input aria-label="Amount $ (optional)" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount $ (optional)" inputMode="decimal" style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add deal</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function DealStageControl({ dealId, currentStage, stages }: {
  dealId: string;
  currentStage: string;
  stages: { key: string; label: string; probability: number }[];
}) {
  const router = useRouter();
  const [stage_key, setStageKey] = useState(currentStage);
  const [lost_reason, setLostReason] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (stage_key === 'lost' && !lost_reason.trim()) {
      setMsg('Lost reason is required when moving to Lost.');
      return;
    }
    const res = await fetch(`/api/deals/${dealId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage_key, lost_reason: stage_key === 'lost' ? lost_reason.trim() : null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Stage updated.' : (data.error ?? 'Could not update stage.'));
    if (res.ok) { setLostReason(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: 8 }}>
      <select aria-label="Stage" value={stage_key} onChange={(e) => setStageKey(e.target.value)} style={{ padding: 4 }}>
        {stages.map((s) => (<option key={s.key} value={s.key}>{s.label}</option>))}
      </select>
      {stage_key === 'lost' && (
        <input aria-label="Lost reason (required)" value={lost_reason} onChange={(e) => setLostReason(e.target.value)} placeholder="Lost reason (required)" required style={{ padding: 4 }} />
      )}
      <button type="submit" style={{ padding: '4px 10px' }}>Move</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function BoardForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    setMsg(res.ok ? 'Board added (To Do / Doing / Done columns).' : 'Could not add board.');
    if (res.ok) { setName(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Board name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Board name" required style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add board</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export type BoardColumn = { key: string; label: string; sort_order: number };
export type BoardItem = { id: string; title: string; source_type: string | null; source_id: string | null; column_key: string; position: number; due_date: string | null };
export type BoardView = { id: string; name: string; columns: BoardColumn[]; items: BoardItem[] };

export function BoardItemForm({ board }: { board: BoardView }) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [source_type, setSourceType] = useState('');
  const [source_id, setSourceId] = useState('');
  const [column_key, setColumnKey] = useState(board.columns[0]?.key ?? '');
  const [due_date, setDueDate] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/boards/${board.id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, source_type: source_type || null, source_id: source_id || null, column_key: column_key || null, due_date: due_date || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Item added.' : (data.error ?? 'Could not add item.'));
    if (res.ok) { setTitle(''); setSourceType(''); setSourceId(''); setDueDate(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Item title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Item title" required style={{ padding: 8 }} />
      <select aria-label="Source type" value={source_type} onChange={(e) => setSourceType(e.target.value)} style={{ padding: 8 }}>
        <option value="">No source</option>
        <option value="job">Job</option>
        <option value="deal">Deal</option>
        <option value="ticket">Ticket</option>
      </select>
      <input aria-label="Source id (optional)" value={source_id} onChange={(e) => setSourceId(e.target.value)} placeholder="Source id (optional)" style={{ padding: 8 }} />
      <select aria-label="Board column" value={column_key} onChange={(e) => setColumnKey(e.target.value)} style={{ padding: 8 }}>
        {board.columns.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
      </select>
      <input aria-label="Due date" type="date" value={due_date} onChange={(e) => setDueDate(e.target.value)} style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add item</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function BoardItemMove({ boardId, item, columns }: { boardId: string; item: BoardItem; columns: BoardColumn[] }) {
  const router = useRouter();
  const [column_key, setColumnKey] = useState(item.column_key);
  const [msg, setMsg] = useState('');
  async function move(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/boards/${boardId}/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column_key }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Moved.' : (data.error ?? 'Could not move item.'));
    if (res.ok) router.refresh();
  }
  async function remove() {
    const res = await fetch(`/api/boards/${boardId}/items/${item.id}`, { method: 'DELETE' });
    setMsg(res.ok ? 'Deleted.' : 'Could not delete item.');
    if (res.ok) router.refresh();
    return res.ok;
  }
  return (
    <form onSubmit={move} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: 8 }}>
      <select aria-label="Board column" value={column_key} onChange={(e) => setColumnKey(e.target.value)} style={{ padding: 4 }}>
        {columns.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
      </select>
      <button type="submit" style={{ padding: '4px 10px' }}>Move</button>
      <SafeDeleteButton onDelete={remove} what="board item" name={item.title} style={{ padding: '4px 10px' }} />
      {msg && <span {...(SAFE_DELETE_ON ? { role: 'status' as const } : {})}>{msg}</span>}
    </form>
  );
}

// Defensive: due_date must be a YYYY-MM-DD string by the time it reaches
// this client component (page.tsx normalizes), but never call string
// methods on it blind — a Date slipping through crashed SSR sorting.
function dueStr(d: unknown): string | null {
  if (d === null || d === undefined) return null;
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  return typeof d === 'string' ? d.slice(0, 10) || null : null;
}

function itemLabel(item: BoardItem) {
  const src = item.source_type ? ` [${item.source_type}${item.source_id ? ` ${item.source_id}` : ''}]` : '';
  const due = dueStr(item.due_date);
  return `${item.title}${src}${due ? ` — due ${due}` : ''}`;
}

export function BoardsView({ boards }: { boards: BoardView[] }) {
  const [boardId, setBoardId] = useState(boards[0]?.id ?? '');
  const [view, setView] = useState<'kanban' | 'table' | 'calendar'>('kanban');
  const board = boards.find((b) => b.id === boardId) ?? boards[0];
  if (!board) return <p><small>No boards yet.</small></p>;
  const items = board.items.map((i) => ({ ...i, due_date: dueStr(i.due_date) }));
  const sorted = [...items].sort((a, b) => a.position - b.position);
  const dated = sorted.filter((i) => i.due_date).sort((a, b) => (a.due_date as string).localeCompare(b.due_date as string));
  const undated = sorted.filter((i) => !i.due_date);
  const byDate = new Map<string, BoardItem[]>();
  for (const item of dated) {
    const list = byDate.get(item.due_date as string) ?? [];
    list.push(item);
    byDate.set(item.due_date as string, list);
  }
  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select aria-label="Board" value={board.id} onChange={(e) => setBoardId(e.target.value)} style={{ padding: 8 }}>
          {boards.map((b) => (<option key={b.id} value={b.id}>{b.name}</option>))}
        </select>
        <span>
          <button type="button" onClick={() => setView('kanban')} disabled={view === 'kanban'} style={{ padding: '8px 12px' }}>Kanban</button>{' '}
          <button type="button" onClick={() => setView('table')} disabled={view === 'table'} style={{ padding: '8px 12px' }}>Table</button>{' '}
          <button type="button" onClick={() => setView('calendar')} disabled={view === 'calendar'} style={{ padding: '8px 12px' }}>By date</button>
        </span>
      </div>
      {/* key resets the form when the board switches, so a stale
          column_key from the previous board's columns can't leak into a
          new item on this board. */}
      <BoardItemForm key={board.id} board={board} />
      {view === 'kanban' && board.columns.map((c) => {
        const inColumn = sorted.filter((i) => i.column_key === c.key);
        return (
          <div key={c.key}>
            <h3>{c.label} ({inColumn.length})</h3>
            {inColumn.length === 0 ? (
              <p><small>No items in this column.</small></p>
            ) : (
              <ul>
                {inColumn.map((item) => (
                  <li key={item.id}>{itemLabel(item)}<BoardItemMove boardId={board.id} item={item} columns={board.columns} /></li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {view === 'table' && (
        <table>
          <thead><tr><th>Title</th><th>Source</th><th>Column</th><th>Due</th><th>Move / delete</th></tr></thead>
          <tbody>
            {sorted.map((item) => {
              const col = board.columns.find((c) => c.key === item.column_key);
              return (
                <tr key={item.id}>
                  <td>{item.title}</td>
                  <td>{item.source_type ? `${item.source_type} ${item.source_id ?? ''}` : '—'}</td>
                  <td>{col?.label ?? item.column_key}</td>
                  <td>{item.due_date ?? '—'}</td>
                  <td><BoardItemMove boardId={board.id} item={item} columns={board.columns} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {view === 'calendar' && (
        <div>
          {[...byDate.entries()].map(([date, items]) => (
            <div key={date}>
              <h3>{date} ({items.length})</h3>
              <ul>
                {items.map((item) => (
                  <li key={item.id}>{itemLabel(item)}<BoardItemMove boardId={board.id} item={item} columns={board.columns} /></li>
                ))}
              </ul>
            </div>
          ))}
          <h3>No due date ({undated.length})</h3>
          {undated.length === 0 ? (
            <p><small>Every item has a due date.</small></p>
          ) : (
            <ul>
              {undated.map((item) => (
                <li key={item.id}>{itemLabel(item)}<BoardItemMove boardId={board.id} item={item} columns={board.columns} /></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function ContactForm({ companies }: { companies: { id: string; name: string }[] }) {
  const [display_name, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [company_id, setCompanyId] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ display_name, email: email || null, phone: phone || null, company_id: company_id || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Contact added.' : (data.error ?? 'Could not add contact.'));
    // router.refresh() does not repaint this page (the workspace payload
    // stays on the previous list). A full load shows the contact that was saved.
    if (res.ok) window.location.assign('/workspace');
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Contact name" value={display_name} onChange={(e) => setDisplayName(e.target.value)} placeholder="Contact name" required style={{ padding: 8 }} />
      <input aria-label="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" style={{ padding: 8 }} />
      <input aria-label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" style={{ padding: 8 }} />
      <select aria-label="Company" value={company_id} onChange={(e) => setCompanyId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No company</option>
        {companies.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
      </select>
      <button type="submit" style={{ padding: '8px 16px' }}>Add contact</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export type TicketContact = { id: string; display_name: string };
export type TicketStage = { key: string; label: string };
export type Ticket = {
  id: string; title: string; description: string | null; stage_key: string;
  stage_label: string | null; priority: string; sla_due_at: string | null;
  is_overdue: boolean; company_name: string | null; contact_name: string | null;
  assignee_id: string | null; assignee_name: string | null;
};

const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

// datetime-local yields a zone-less wall time ("2026-11-20T12:00").
// Sending it verbatim lets Postgres TIMESTAMPTZ interpret it in the
// session timezone (UTC on Vercel = 6h early for Gulfport). Convert to
// an offset-aware ISO string in the browser's local timezone first, so
// the stored instant matches what the user entered. Invalid input is
// passed through untouched so the server can 400 it.
function slaToIso(local: string): string | null {
  if (!local) return null;
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? local : d.toISOString();
}

export function TicketForm({ companies, contacts }: {
  companies: { id: string; name: string }[];
  contacts: TicketContact[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [company_id, setCompanyId] = useState('');
  const [contact_id, setContactId] = useState('');
  const [assignee_id, setAssigneeId] = useState('');
  const [priority, setPriority] = useState('medium');
  const [sla_due_at, setSlaDueAt] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/tickets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title, description: description || null,
        company_id: company_id || null, contact_id: contact_id || null,
        assignee_id: assignee_id || null, priority, sla_due_at: slaToIso(sla_due_at),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Ticket added.' : (data.error ?? 'Could not add ticket.'));
    if (res.ok) {
      setTitle(''); setDescription(''); setCompanyId(''); setContactId('');
      setAssigneeId(''); setPriority('medium'); setSlaDueAt(''); router.refresh();
    }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Ticket title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ticket title" required style={{ padding: 8 }} />
      <input aria-label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" style={{ padding: 8 }} />
      <select aria-label="Company" value={company_id} onChange={(e) => setCompanyId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No company</option>
        {companies.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
      </select>
      <select aria-label="Contact" value={contact_id} onChange={(e) => setContactId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No contact</option>
        {contacts.map((c) => (<option key={c.id} value={c.id}>{c.display_name}</option>))}
      </select>
      <select aria-label="Assignee" value={assignee_id} onChange={(e) => setAssigneeId(e.target.value)} style={{ padding: 8 }}>
        <option value="">Unassigned</option>
        {contacts.map((c) => (<option key={c.id} value={c.id}>{c.display_name}</option>))}
      </select>
      <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} style={{ padding: 8 }}>
        {PRIORITIES.map((p) => (<option key={p} value={p}>{p}</option>))}
      </select>
      <input aria-label="SLA due" type="datetime-local" value={sla_due_at} onChange={(e) => setSlaDueAt(e.target.value)} style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add ticket</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function TicketEditControl({ ticket, stages, contacts }: {
  ticket: Ticket; stages: TicketStage[]; contacts: TicketContact[];
}) {
  const router = useRouter();
  const [stage_key, setStageKey] = useState(ticket.stage_key);
  const [assignee_id, setAssigneeId] = useState(ticket.assignee_id ?? '');
  const [priority, setPriority] = useState(ticket.priority);
  const [sla_due_at, setSlaDueAt] = useState(ticket.sla_due_at ?? '');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/tickets/${ticket.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stage_key, priority, sla_due_at: slaToIso(sla_due_at),
        assignee_id: assignee_id || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Ticket updated.' : (data.error ?? 'Could not update ticket.'));
    if (res.ok) router.refresh();
  }
  return (
    <form onSubmit={submit} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: 8 }}>
      <select aria-label="Stage" value={stage_key} onChange={(e) => setStageKey(e.target.value)} style={{ padding: 4 }}>
        {stages.map((s) => (<option key={s.key} value={s.key}>{s.label}</option>))}
      </select>
      <select aria-label="Assignee" value={assignee_id} onChange={(e) => setAssigneeId(e.target.value)} style={{ padding: 4 }}>
        <option value="">Unassigned</option>
        {contacts.map((c) => (<option key={c.id} value={c.id}>{c.display_name}</option>))}
      </select>
      <select aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} style={{ padding: 4 }}>
        {PRIORITIES.map((p) => (<option key={p} value={p}>{p}</option>))}
      </select>
      <input aria-label="SLA due" type="datetime-local" value={sla_due_at} onChange={(e) => setSlaDueAt(e.target.value)} style={{ padding: 4 }} />
      <button type="submit" style={{ padding: '4px 10px' }}>Save</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export type SequenceStep = {
  id: string; sequence_id: string; step_order: number; channel: string;
  delay_days: number; template: string | null; exit_condition: string | null;
};
export type SequenceView = {
  id: string; name: string; description: string | null;
  step_count: number; enrollment_count: number; steps: SequenceStep[];
};
export type EnrollmentStep = SequenceStep & { progress_status: string };
export type EnrollmentView = {
  id: string; sequence_id: string; contact_id: string; deal_id: string | null;
  sequence_name: string | null; contact_name: string | null; deal_name: string | null;
  status: string; exit_reason: string | null; exit_note: string | null;
  step_count: number; steps_done: number; steps: EnrollmentStep[];
};

const CHANNELS = ['email', 'text', 'call', 'task'];
const EXIT_CONDITIONS = [
  // QA #1 wording: the default applies to the SEQUENCE only when every
  // step is default — a default step contributes nothing on its own.
  // 'none' likewise contributes nothing; other steps may still exit.
  { value: '', label: 'Default (no exit opinion — sequence default applies only if every step is default)' },
  { value: 'reply', label: 'reply' },
  { value: 'booking', label: 'booking' },
  { value: 'reply_or_booking', label: 'reply or booking' },
  { value: 'none', label: 'none (contributes no exit — other steps may still exit)' },
];

export function SequenceForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/sequences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, description: description || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Sequence added.' : (data.error ?? 'Could not add sequence.'));
    if (res.ok) { setName(''); setDescription(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Sequence name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sequence name" required style={{ padding: 8 }} />
      <input aria-label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add sequence</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function StepForm({ sequenceId }: { sequenceId: string }) {
  const router = useRouter();
  const [channel, setChannel] = useState('email');
  const [delay_days, setDelayDays] = useState('0');
  const [template, setTemplate] = useState('');
  const [exit_condition, setExitCondition] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/sequences/${sequenceId}/steps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel, delay_days: delay_days === '' ? 0 : Number(delay_days),
        template: template || null, exit_condition: exit_condition || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Step added.' : (data.error ?? 'Could not add step.'));
    if (res.ok) { setChannel('email'); setDelayDays('0'); setTemplate(''); setExitCondition(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
      <select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)} style={{ padding: 4 }}>
        {CHANNELS.map((c) => (<option key={c} value={c}>{c}</option>))}
      </select>
      <input aria-label="Delay (days)" type="number" min="0" value={delay_days} onChange={(e) => setDelayDays(e.target.value)} placeholder="Delay (days)" style={{ padding: 4, width: 110 }} />
      <input aria-label="Template / message body" value={template} onChange={(e) => setTemplate(e.target.value)} placeholder="Template / message body" style={{ padding: 4, flex: 1 }} />
      <select aria-label="Exit condition" value={exit_condition} onChange={(e) => setExitCondition(e.target.value)} style={{ padding: 4 }}>
        {EXIT_CONDITIONS.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
      <button type="submit" style={{ padding: '4px 10px' }}>Add step</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function StepOrderControl({ sequenceId, step, position }: { sequenceId: string; step: SequenceStep; position?: number }) {
  const router = useRouter();
  const [step_order, setStepOrder] = useState(String(step.step_order));
  const [msg, setMsg] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/sequences/${sequenceId}/steps/${step.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step_order: Number(step_order) }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Order saved.' : (data.error ?? 'Could not save order.'));
    if (res.ok) router.refresh();
  }
  async function remove() {
    const res = await fetch(`/api/sequences/${sequenceId}/steps/${step.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Step deleted.' : (data.error ?? 'Could not delete step.'));
    if (res.ok) router.refresh();
    return res.ok;
  }
  return (
    <span style={{ display: 'inline-flex', gap: 4, marginLeft: 8, ...(SAFE_DELETE_ON ? { flexWrap: 'wrap' as const, verticalAlign: 'top' } : {}) }}>
      <form onSubmit={save} style={{ display: 'inline-flex', gap: 4 }}>
        <input aria-label="Step order" type="number" min="0" value={step_order} onChange={(e) => setStepOrder(e.target.value)} style={{ padding: 2, width: 56 }} />
        <button type="submit" style={{ padding: '2px 8px' }}>Reorder</button>
      </form>
      <SafeDeleteButton onDelete={remove} what="sequence step" name={stepLabel(position, step.channel)} legacyNoType style={{ padding: '2px 8px' }} />
      {msg && <span {...(SAFE_DELETE_ON ? { role: 'status' as const } : {})}>{msg}</span>}
    </span>
  );
}

export function EnrollmentForm({ sequences, contacts, deals }: {
  sequences: { id: string; name: string }[];
  contacts: TicketContact[];
  deals: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [sequence_id, setSequenceId] = useState('');
  const [contact_id, setContactId] = useState('');
  const [deal_id, setDealId] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/enrollments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sequence_id: sequence_id || null, contact_id: contact_id || null,
        deal_id: deal_id || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Contact enrolled.' : (data.error ?? 'Could not enroll.'));
    if (res.ok) { setSequenceId(''); setContactId(''); setDealId(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <select aria-label="Sequence" value={sequence_id} onChange={(e) => setSequenceId(e.target.value)} style={{ padding: 8 }} required>
        <option value="">Select sequence</option>
        {sequences.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
      </select>
      <select aria-label="Contact" value={contact_id} onChange={(e) => setContactId(e.target.value)} style={{ padding: 8 }} required>
        <option value="">Select contact</option>
        {contacts.map((c) => (<option key={c.id} value={c.id}>{c.display_name}</option>))}
      </select>
      <select aria-label="Deal" value={deal_id} onChange={(e) => setDealId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No deal (optional)</option>
        {deals.map((d) => (<option key={d.id} value={d.id}>{d.name}</option>))}
      </select>
      <button type="submit" style={{ padding: '8px 16px' }}>Enroll</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function EnrollmentControls({ enrollment }: { enrollment: EnrollmentView }) {
  const router = useRouter();
  const [msg, setMsg] = useState('');
  const [preview, setPreview] = useState('');
  async function markDone(stepId: string) {
    const res = await fetch(`/api/enrollments/${enrollment.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step_id: stepId, step_status: 'done' }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Step marked done.' : (data.error ?? 'Could not update step.'));
    if (res.ok) router.refresh();
  }
  async function dryRun() {
    const res = await fetch(`/api/enrollments/${enrollment.id}/dry-run`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setPreview(`${data.message} Preview (${data.step.channel}): ${data.step.template ?? '(no template)'}`);
      setMsg('');
    } else {
      setMsg(data.error ?? 'Could not preview step.');
    }
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: 8 }}>
      {enrollment.status === 'active' && (
        <button onClick={dryRun} style={{ padding: '2px 8px' }}>Dry-run next step</button>
      )}
      {msg && <span>{msg}</span>}
      {preview && <span><strong>{preview}</strong></span>}
      {/* QA #4: labels use the step's position in the displayed list,
          not step_order + 1, so colliding orders can never produce
          duplicate "Mark step N done" buttons. */}
      {enrollment.steps.map((s, i) => s.progress_status === 'pending' ? (
        <button key={s.id} onClick={() => markDone(s.id)} style={{ padding: '2px 8px' }}>
          Mark step {i + 1} done
        </button>
      ) : null)}
    </span>
  );
}

export function ExitEventForm({ enrollmentId, disabled }: { enrollmentId: string; disabled: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState('reply');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/enrollments/${enrollmentId}/exit-events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, note: note || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? `Event recorded. Status: ${data.enrollment?.status ?? '?'}.` : (data.error ?? 'Could not record event.'));
    if (res.ok) { setNote(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap', marginLeft: 8 }}>
      <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} style={{ padding: 2 }} disabled={disabled}>
        <option value="reply">reply</option>
        <option value="booking">booking</option>
      </select>
      <input aria-label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" style={{ padding: 2 }} disabled={disabled} />
      <button type="submit" style={{ padding: '2px 8px' }} disabled={disabled}>Record exit event</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export type CampaignAttributionView = { campaign_id: string; submissions: number; contacts_linked: number; deals_created: number; deals_won_value_cents: number };
export type CampaignView = { id: string; name: string; channel: string | null; status: string; start_date: string | null; end_date: string | null; budget_cents: number | null; attribution_source_key: string | null; attribution: CampaignAttributionView };
export type IntakeFieldView = { id: string; form_id: string; label: string; field_type: string; required: boolean; sort_order: number; condition_field_id: string | null; condition_value: string | null };
export type IntakeSubmissionView = { id: string; normalized_email: string | null; contact_id: string | null; deal_id: string | null; submitted_at: unknown; contact_name: string | null; deal_name: string | null };
export type IntakeFormView = { id: string; campaign_id: string | null; name: string; description: string | null; create_deal: boolean; deal_stage_key: string | null; note_sequence_id: string | null; fields: IntakeFieldView[]; submissions: IntakeSubmissionView[] };

export function CampaignForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('active');
  const [start_date, setStartDate] = useState('');
  const [end_date, setEndDate] = useState('');
  const [budget, setBudget] = useState('');
  const [attribution_source_key, setSourceKey] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const budget_cents = budget.trim() === '' ? null : dollarsToCents(budget);
    if (budget_cents !== null && !Number.isFinite(budget_cents)) {
      setMsg('Budget must be a non-negative dollar figure.');
      return;
    }
    const res = await fetch('/api/campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, channel: channel || null, status, start_date: start_date || null, end_date: end_date || null, budget_cents, attribution_source_key: attribution_source_key || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Campaign added.' : (data.error ?? 'Could not add campaign.'));
    if (res.ok) { setName(''); setChannel(''); setStatus('active'); setStartDate(''); setEndDate(''); setBudget(''); setSourceKey(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Campaign name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Campaign name" required style={{ padding: 8 }} />
      <input aria-label="Channel (free text, e.g. website)" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Channel (free text, e.g. website)" style={{ padding: 8 }} />
      <input aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Status" style={{ padding: 8 }} />
      <input aria-label="Start date" type="date" value={start_date} onChange={(e) => setStartDate(e.target.value)} style={{ padding: 8 }} />
      <input aria-label="End date" type="date" value={end_date} onChange={(e) => setEndDate(e.target.value)} style={{ padding: 8 }} />
      <input aria-label="Budget $ (optional)" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Budget $ (optional)" inputMode="decimal" style={{ padding: 8 }} />
      <input aria-label="Attribution source key (optional)" value={attribution_source_key} onChange={(e) => setSourceKey(e.target.value)} placeholder="Attribution source key (optional)" style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Add campaign</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function IntakeFormForm({ campaigns, stages, sequences }: {
  campaigns: { id: string; name: string }[];
  stages: { key: string; label: string }[];
  sequences: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [campaign_id, setCampaignId] = useState('');
  const [description, setDescription] = useState('');
  const [create_deal, setCreateDeal] = useState(false);
  const [deal_stage_key, setDealStageKey] = useState('new');
  const [note_sequence_id, setNoteSequenceId] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/intake-forms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, campaign_id: campaign_id || null, description: description || null, create_deal, deal_stage_key: create_deal ? deal_stage_key : null, note_sequence_id: note_sequence_id || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Intake form added.' : (data.error ?? 'Could not add form.'));
    if (res.ok) { setName(''); setCampaignId(''); setDescription(''); setCreateDeal(false); setDealStageKey('new'); setNoteSequenceId(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Form name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Form name" required style={{ padding: 8 }} />
      <select aria-label="Campaign" value={campaign_id} onChange={(e) => setCampaignId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No campaign</option>
        {campaigns.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
      </select>
      <input aria-label="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" style={{ padding: 8 }} />
      <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
        <input type="checkbox" checked={create_deal} onChange={(e) => setCreateDeal(e.target.checked)} /> Create a deal on submit
      </label>
      {create_deal && (
        <select aria-label="Deal stage for new deals" value={deal_stage_key} onChange={(e) => setDealStageKey(e.target.value)} style={{ padding: 8 }}>
          {stages.map((s) => (<option key={s.key} value={s.key}>{s.label}</option>))}
        </select>
      )}
      <select aria-label="Follow-up sequence (noted only)" value={note_sequence_id} onChange={(e) => setNoteSequenceId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No noted sequence</option>
        {sequences.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
      </select>
      <button type="submit" style={{ padding: '8px 16px' }}>Add intake form</button>
      {msg && <span>{msg}</span>}
      <span><small>Noted sequence is a note only — it is never executed and nothing is sent.</small></span>
    </form>
  );
}

export function IntakeFieldForm({ form }: { form: IntakeFormView }) {
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [field_type, setFieldType] = useState('text');
  const [required, setRequired] = useState(false);
  const [condition_field_id, setConditionFieldId] = useState('');
  const [condition_value, setConditionValue] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (condition_field_id && !condition_value.trim()) {
      setMsg('Condition value is required when a condition field is picked.');
      return;
    }
    const res = await fetch(`/api/intake-forms/${form.id}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, field_type, required, condition_field_id: condition_field_id || null, condition_value: condition_field_id ? condition_value.trim() : null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Field added.' : (data.error ?? 'Could not add field.'));
    if (res.ok) { setLabel(''); setFieldType('text'); setRequired(false); setConditionFieldId(''); setConditionValue(''); router.refresh(); }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Field label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Field label" required style={{ padding: 8 }} />
      <select aria-label="Field type" value={field_type} onChange={(e) => setFieldType(e.target.value)} style={{ padding: 8 }}>
        <option value="text">text</option>
        <option value="email">email</option>
        <option value="phone">phone</option>
        <option value="number">number</option>
        <option value="textarea">textarea</option>
        <option value="select">select</option>
        <option value="checkbox">checkbox</option>
      </select>
      <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required
      </label>
      <select aria-label="Show only when field" value={condition_field_id} onChange={(e) => setConditionFieldId(e.target.value)} style={{ padding: 8 }}>
        <option value="">Always shown</option>
        {form.fields.map((f) => (<option key={f.id} value={f.id}>Shown only when “{f.label}” equals…</option>))}
      </select>
      {condition_field_id && (
        <input aria-label="Condition value" value={condition_value} onChange={(e) => setConditionValue(e.target.value)} placeholder="Condition value" required style={{ padding: 8 }} />
      )}
      <button type="submit" style={{ padding: '8px 16px' }}>Add field</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

// Demo intake: renders the form's fields, evaluates conditional
// visibility client-side (a hidden field's answer is never sent), and
// posts only field answers. Labeled as a demo everywhere: no real
// message is ever sent, and a noted sequence is never executed.
export function TestIntakeForm({ form }: { form: IntakeFormView }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  // S-3: trim the answer before comparison, mirroring the server's
  // isFieldVisible — a padded answer (" other") must match "other".
  const visible = (f: IntakeFieldView): boolean => {
    if (!f.condition_field_id) return true;
    const answer = values[f.condition_field_id];
    if (answer === undefined) return false;
    return answer.trim() === f.condition_value;
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const send: Record<string, string> = {};
    for (const f of form.fields) {
      if (visible(f) && values[f.id] !== undefined) send[f.id] = values[f.id];
    }
    const res = await fetch(`/api/intake-forms/${form.id}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: send }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const bits = [`Submission saved${data.deduped ? ' (repeat email — existing submission updated, no duplicate contact)' : ''}.`];
      if (data.contact) bits.push(`Linked contact: ${data.contact.display_name} (${data.contact.email}).`);
      else bits.push('No contact linked (no email given).');
      if (data.deal) bits.push(`Deal: ${data.deal.name} (${data.deal.stage_key}).`);
      setMsg(bits.join(' '));
      setValues({});
      router.refresh();
    } else {
      setMsg(data.error ?? 'Could not submit intake.');
    }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', border: '1px dashed #888', padding: 8 }}>
      <span><strong>Demo intake — {form.name}.</strong> <small>No real message is ever sent.</small></span>
      {form.fields.filter(visible).map((f) => (
        f.field_type === 'textarea' ? (
          <textarea aria-label={`${f.label}${f.required ? ' (required)' : ''}`} key={f.id} value={values[f.id] ?? ''} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })} placeholder={`${f.label}${f.required ? ' *' : ''}`} required={f.required} style={{ padding: 8 }} />
        ) : (
          <input aria-label={`${f.label}${f.required ? ' (required)' : ''}`} key={f.id} value={values[f.id] ?? ''} onChange={(e) => setValues({ ...values, [f.id]: e.target.value })} placeholder={`${f.label}${f.required ? ' *' : ''}`} required={f.required} style={{ padding: 8 }} />
        )
      ))}
      {form.fields.length === 0 && <span><small>Add a field first.</small></span>}
      <button type="submit" style={{ padding: '8px 16px' }}>Submit demo intake</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export type ActivityLink = { id: string; label: string };
export type Activity = {
  id: string;
  kind: string;
  title: string | null;
  body: string | null;
  status: string | null;
  due_at: string | null;
  completed_at: string | null;
  is_overdue: boolean;
  contact_id: string | null;
  company_id: string | null;
  deal_id: string | null;
  ticket_id: string | null;
  assignee_id: string | null;
  contact_name: string | null;
  company_name: string | null;
  deal_name: string | null;
  ticket_title: string | null;
  assignee_name: string | null;
};

const ACTIVITY_KINDS = ['note', 'task', 'call', 'meeting'];
const TASK_STATUSES = ['open', 'done'];

export function ActivityForm({ companies, contacts, deals, tickets, defaultContactId = '', defaultCompanyId = '' }: {
  companies: ActivityLink[];
  contacts: ActivityLink[];
  deals: ActivityLink[];
  tickets: ActivityLink[];
  defaultContactId?: string;
  defaultCompanyId?: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState('note');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState('open');
  const [due_at, setDueAt] = useState('');
  const [contact_id, setContactId] = useState(defaultContactId);
  const [company_id, setCompanyId] = useState(defaultCompanyId);
  const [deal_id, setDealId] = useState('');
  const [ticket_id, setTicketId] = useState('');
  const [assignee_id, setAssigneeId] = useState('');
  const [msg, setMsg] = useState('');
  const isTask = kind === 'task';
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload: Record<string, unknown> = {
      kind,
      title: title || null,
      body: body || null,
      contact_id: contact_id || null,
      company_id: company_id || null,
      deal_id: deal_id || null,
      ticket_id: ticket_id || null,
      assignee_id: assignee_id || null,
    };
    if (isTask) {
      payload.status = status;
      payload.due_at = slaToIso(due_at);
    }
    const res = await fetch('/api/activities', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Activity added.' : (data.error ?? 'Could not add activity.'));
    if (res.ok) {
      setTitle(''); setBody(''); setStatus('open'); setDueAt('');
      setContactId(defaultContactId); setCompanyId(defaultCompanyId); setDealId(''); setTicketId('');
      setAssigneeId(''); router.refresh();
    }
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} style={{ padding: 8 }}>
        {ACTIVITY_KINDS.map((k) => (<option key={k} value={k}>{k}</option>))}
      </select>
      <input aria-label={isTask ? 'Task title' : 'Title (optional)'} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={isTask ? 'Task title' : 'Title (optional)'} style={{ padding: 8 }} />
      <input aria-label={kind === 'note' ? 'Note body' : 'Details (optional)'} value={body} onChange={(e) => setBody(e.target.value)} placeholder={kind === 'note' ? 'Note body' : 'Details (optional)'} style={{ padding: 8, minWidth: 220 }} />
      {isTask && (
        <>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ padding: 8 }}>
            {TASK_STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}
          </select>
          <input aria-label="Due" type="datetime-local" value={due_at} onChange={(e) => setDueAt(e.target.value)} style={{ padding: 8 }} />
          <select aria-label="Assignee" value={assignee_id} onChange={(e) => setAssigneeId(e.target.value)} style={{ padding: 8 }}>
            <option value="">Unassigned</option>
            {contacts.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
          </select>
        </>
      )}
      <select aria-label="Contact" value={contact_id} onChange={(e) => setContactId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No contact</option>
        {contacts.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
      </select>
      <select aria-label="Company" value={company_id} onChange={(e) => setCompanyId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No company</option>
        {companies.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
      </select>
      <select aria-label="Deal" value={deal_id} onChange={(e) => setDealId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No deal</option>
        {deals.map((d) => (<option key={d.id} value={d.id}>{d.label}</option>))}
      </select>
      <select aria-label="Ticket" value={ticket_id} onChange={(e) => setTicketId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No ticket</option>
        {tickets.map((t) => (<option key={t.id} value={t.id}>{t.label}</option>))}
      </select>
      <button type="submit" style={{ padding: '8px 16px' }}>Add activity</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function ActivityEditControl({ activity, contacts }: {
  activity: Activity;
  contacts: ActivityLink[];
}) {
  const router = useRouter();
  const [status, setStatus] = useState(activity.status ?? 'open');
  const [due_at, setDueAt] = useState(activity.due_at ?? '');
  const [assignee_id, setAssigneeId] = useState(activity.assignee_id ?? '');
  const [msg, setMsg] = useState('');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/activities/${activity.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status, due_at: slaToIso(due_at), assignee_id: assignee_id || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Task updated.' : (data.error ?? 'Could not update task.'));
    if (res.ok) router.refresh();
  }
  async function remove() {
    const res = await fetch(`/api/activities/${activity.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Deleted.' : (data.error ?? 'Could not delete.'));
    if (res.ok) router.refresh();
    return res.ok;
  }
  return (
    <form onSubmit={save} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: 8 }}>
      {activity.kind === 'task' && (
        <>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} style={{ padding: 4 }}>
            {TASK_STATUSES.map((s) => (<option key={s} value={s}>{s}</option>))}
          </select>
          <input aria-label="Due" type="datetime-local" value={due_at} onChange={(e) => setDueAt(e.target.value)} style={{ padding: 4 }} />
          <select aria-label="Assignee" value={assignee_id} onChange={(e) => setAssigneeId(e.target.value)} style={{ padding: 4 }}>
            <option value="">Unassigned</option>
            {contacts.map((c) => (<option key={c.id} value={c.id}>{c.label}</option>))}
          </select>
          <button type="submit" style={{ padding: '4px 10px' }}>Save</button>
        </>
      )}
      <SafeDeleteButton onDelete={remove} what={activity.kind === 'task' ? 'task' : activity.kind} name={activity.title ?? activity.body ?? null} style={{ padding: '4px 10px' }} />
      {msg && <span {...(SAFE_DELETE_ON ? { role: 'status' as const } : {})}>{msg}</span>}
    </form>
  );
}

export function CompanyEditForm({ company }: {
  company: { id: string; name: string; phone: string | null; website: string | null };
}) {
  const router = useRouter();
  const [name, setName] = useState(company.name);
  const [phone, setPhone] = useState(company.phone ?? '');
  const [website, setWebsite] = useState(company.website ?? '');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/companies/${company.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, phone: phone || null, website: website || null }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Company updated.' : (data.error ?? 'Could not update company.'));
    if (res.ok) router.refresh();
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Company name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" required style={{ padding: 8 }} />
      <input aria-label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" style={{ padding: 8 }} />
      <input aria-label="Website (optional)" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website (optional)" style={{ padding: 8 }} />
      <button type="submit" style={{ padding: '8px 16px' }}>Save company</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}

export function ContactEditForm({ contact, companies }: {
  contact: { id: string; display_name: string; email: string | null; phone: string | null; company_id: string | null };
  companies: { id: string; name: string }[];
}) {
  const [display_name, setDisplayName] = useState(contact.display_name);
  const [email, setEmail] = useState(contact.email ?? '');
  const [phone, setPhone] = useState(contact.phone ?? '');
  const [company_id, setCompanyId] = useState(contact.company_id ?? '');
  const [msg, setMsg] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`/api/contacts/${contact.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        display_name, email: email || null, phone: phone || null, company_id: company_id || null,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Contact updated.' : (data.error ?? 'Could not update contact.'));
    // Same as add: refresh leaves the server-rendered phone and heading stale.
    if (res.ok) window.location.assign(`/contacts/${contact.id}`);
  }
  return (
    <form onSubmit={submit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <input aria-label="Contact name" value={display_name} onChange={(e) => setDisplayName(e.target.value)} placeholder="Contact name" required style={{ padding: 8 }} />
      <input aria-label="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email (optional)" style={{ padding: 8 }} />
      <input aria-label="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" style={{ padding: 8 }} />
      <select aria-label="Company" value={company_id} onChange={(e) => setCompanyId(e.target.value)} style={{ padding: 8 }}>
        <option value="">No company</option>
        {companies.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
      </select>
      <button type="submit" style={{ padding: '8px 16px' }}>Save contact</button>
      {msg && <span>{msg}</span>}
    </form>
  );
}
