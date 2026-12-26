'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ACTIONS,
  ACTION_RESULTS,
  BOARDS,
  MAX_NOTE_LENGTH,
  OVERLAY_STORAGE_KEY,
  actionLabel,
  applyAction,
  applyDone,
  applyNotes,
  applyOverlay,
  exportState,
  isOverdue,
  mergeOverlays,
  overlayFromTasks,
  parseOverlay,
  tasksInColumn,
  type ColumnKey,
  type Task,
  type TaskAction,
  type TaskBoard,
  type TaskOverlay,
} from '@/lib/my-tasks.mjs';
import '@/app/tasks/tasks.css';

function todayCst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDueLabel(due: string, today: string): string {
  const overdue = isOverdue(due, today);
  if (due === today) return 'Due today';
  return overdue ? `Overdue ${due}` : `Due ${due}`;
}

function loadLocalOverlay(): TaskOverlay {
  try {
    return parseOverlay(window.localStorage.getItem(OVERLAY_STORAGE_KEY));
  } catch {
    return {};
  }
}

export default function MyTasksBoard({ board }: { board: TaskBoard }) {
  const [overlay, setOverlay] = useState<TaskOverlay>({});
  const [storage, setStorage] = useState<'local' | 'blob' | 'loading'>('loading');
  const [status, setStatus] = useState('Loading saved notes…');
  const [assignee, setAssignee] = useState<string>('all');
  const today = todayCst();
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;

  useEffect(() => {
    const local = loadLocalOverlay();
    setOverlay(local);
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/my-tasks/state', { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && data?.ok && data.storage === 'blob') {
          const merged = mergeOverlays(local, data.tasks);
          setOverlay(merged);
          window.localStorage.setItem(OVERLAY_STORAGE_KEY, JSON.stringify(merged));
          setStorage('blob');
          setStatus('Notes and done switches also save so I can read them later.');
        } else {
          setStorage('local');
          setStatus(data?.message || 'Notes stay on this device for now. Use Export notes so I can read them.');
        }
      } catch {
        if (!cancelled) {
          setStorage('local');
          setStatus('Notes stay on this device for now. Use Export notes so I can read them.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const persistRemote = useCallback((nextOverlay: TaskOverlay) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        const res = await fetch('/api/my-tasks/state', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ tasks: nextOverlay }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.ok && data.storage === 'blob') {
          setStorage('blob');
          setStatus('Saved. I can read your done switches and notes.');
        } else if (storage !== 'blob') {
          setStatus(data?.message || 'Saved on this device. Export notes so I can read them.');
        }
      } catch {
        setStatus('Saved on this device only. Export notes so I can read them.');
      }
    }, 600);
  }, [storage]);

  function persist(nextTasks: Task[]) {
    // The overlay is shared by every board. Keep entries that belong to the
    // other boards and replace only this board's entries.
    const ids = new Set(board.tasks.map((t) => t.id));
    const others = Object.fromEntries(Object.entries(overlayRef.current).filter(([id]) => !ids.has(id)));
    const next = { ...others, ...overlayFromTasks(board.tasks, nextTasks) };
    setOverlay(next);
    window.localStorage.setItem(OVERLAY_STORAGE_KEY, JSON.stringify(next));
    persistRemote(next);
  }

  const tasks = useMemo(() => applyOverlay(board.tasks, overlay), [board.tasks, overlay]);
  const memberName = (id: string | null) => board.members.find((m) => m.id === id)?.name ?? null;
  const visible = assignee === 'all' ? tasks : tasks.filter((t) => t.assignee === assignee);

  function onAction(task: Task, action: TaskAction) {
    persist(tasks.map((t) => (t.id === task.id ? applyAction(t, action, new Date().toISOString()) : t)));
  }
  function onDone(task: Task, done: boolean) {
    persist(tasks.map((t) => (t.id === task.id ? applyDone(t, done, new Date().toISOString()) : t)));
  }
  function onNotes(task: Task, notes: string) {
    persist(tasks.map((t) => (t.id === task.id ? applyNotes(t, notes, new Date().toISOString()) : t)));
  }
  function resetDecisions() {
    const ids = new Set(board.tasks.map((t) => t.id));
    const others = Object.fromEntries(Object.entries(overlayRef.current).filter(([id]) => !ids.has(id)));
    setOverlay(others);
    if (Object.keys(others).length) window.localStorage.setItem(OVERLAY_STORAGE_KEY, JSON.stringify(others));
    else window.localStorage.removeItem(OVERLAY_STORAGE_KEY);
    persistRemote(others);
  }
  function exportNotes() {
    const payload = exportState(tasks, { source: 'oak-office-my-tasks' });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `oak-office-my-tasks-notes-${todayCst()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const boardIds = new Set(board.tasks.map((t) => t.id));
  const hasDecisions = Object.keys(overlay).some((id) => boardIds.has(id));

  return (
    <div className="dash my-tasks">
      <div className="heading">
        <div>
          <small>OAK OFFICE</small>
          <h1>{board.title === 'Owner' ? 'My Tasks' : `${board.title} Tasks`}</h1>
        </div>
        <b className="pill">{visible.length} tasks</b>
      </div>
      <nav className="my-tasks-boards" aria-label="Task boards">
        {BOARDS.map((b) => (
          <Link
            key={b.key}
            href={b.path}
            className={`my-tasks-board-tab${b.key === board.board ? ' is-current' : ''}`}
            aria-current={b.key === board.board ? 'page' : undefined}
          >
            {b.label}
          </Link>
        ))}
      </nav>
      {board.members.length > 0 && (
        <section className="my-tasks-members" aria-label="Board members">
          <ul>
            {board.members.map((m) => (
              <li key={m.id}>
                <b>{m.name}</b>
                {m.role ? <small>{m.role}</small> : null}
                {m.access ? <small>{m.access}</small> : null}
              </li>
            ))}
          </ul>
          {board.members.length > 1 && (
            <div className="my-tasks-filter" role="group" aria-label="Show tasks for">
              {[{ id: 'all', name: 'Everyone' }, ...board.members].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={assignee === m.id}
                  className={assignee === m.id ? 'is-on' : undefined}
                  onClick={() => setAssignee(m.id)}
                >
                  {m.id === 'all' ? m.name : m.name.split(' ')[0]}
                </button>
              ))}
            </div>
          )}
        </section>
      )}
      <p className="notice" role="status">{status}</p>
      <p className="my-tasks-toolbar">
        <button type="button" onClick={exportNotes}>Export notes</button>
        {hasDecisions && (
          <button type="button" onClick={resetDecisions}>Reset my decisions on this device</button>
        )}
      </p>
      <div className="my-tasks-board" role="list" aria-label="My tasks">
        {board.columns.map((column) => {
          const colTasks = tasksInColumn(visible, column.key as ColumnKey);
          return (
            <section className="pipe-col my-tasks-col" key={column.key} role="listitem" aria-label={column.label}>
              <header>
                <h2>{column.label}</h2>
                <small>{colTasks.length}</small>
              </header>
              {colTasks.length === 0 && <p className="dash-goal">No tasks in this column.</p>}
              {colTasks.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  today={today}
                  assigneeName={memberName(task.assignee)}
                  previousAssigneeName={memberName(task.previousAssignee)}
                  onAction={onAction}
                  onDone={onDone}
                  onNotes={onNotes}
                />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function TaskCard({
  task, today, assigneeName, previousAssigneeName, onAction, onDone, onNotes,
}: {
  task: Task;
  assigneeName: string | null;
  previousAssigneeName: string | null;
  today: string;
  onAction: (task: Task, action: TaskAction) => void;
  onDone: (task: Task, done: boolean) => void;
  onNotes: (task: Task, notes: string) => void;
}) {
  const [notes, setNotes] = useState(task.notes || '');
  useEffect(() => { setNotes(task.notes || ''); }, [task.id, task.notes]);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const status = actionLabel(task.action);
  const due = task.due;
  const overdue = Boolean(due && isOverdue(due, today));
  const projectClass = `my-tasks-project my-tasks-project-${slug(task.project)}`;

  function queueNotes(value: string) {
    setNotes(value);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => onNotes(task, value), 500);
  }

  return (
    <article className={`pipe-card my-tasks-card${task.done ? ' is-done' : ''}`} aria-labelledby={`task-${task.id}-title`}>
      <div className="my-tasks-card-top">
        <span className={projectClass}>{task.project}</span>
        {assigneeName ? <span className="my-tasks-assignee">{assigneeName.split(' ')[0]}</span> : null}
        {previousAssigneeName ? <span className="my-tasks-assignee">was {previousAssigneeName.split(' ')[0]}</span> : null}
        <span className={`my-tasks-priority my-tasks-priority-${task.priority}`}>{task.priority}</span>
      </div>
      <b id={`task-${task.id}-title`}>{task.title}</b>
      {task.detail ? <p className="my-tasks-detail">{task.detail}</p> : null}
      <div className="my-tasks-meta">
        {due ? (
          <small className={overdue ? 'my-tasks-overdue' : undefined}>{formatDueLabel(due, today)}</small>
        ) : (
          <small>No due date</small>
        )}
        {status ? <small className={`my-tasks-action-tag my-tasks-action-${task.action}`}>{status}</small> : null}
      </div>
      {task.nextStep ? <p className="my-tasks-next"><b>Next:</b> {task.nextStep}</p> : null}
      {task.source ? (
        <p className="my-tasks-source">
          <b>Source:</b> {task.source.kind}{task.source.date ? ` · ${task.source.date}` : ''}{task.source.subject ? ` · ${task.source.subject}` : ''}
        </p>
      ) : null}
      {task.links.length > 0 && (
        <ul className="my-tasks-links">
          {task.links.map((link) => (
            <li key={link.href}>
              <a className="my-tasks-link" href={link.href} target="_blank" rel="noreferrer">{link.label}</a>
            </li>
          ))}
        </ul>
      )}
      {task.steps.length > 0 && (
        <ol className="my-tasks-steps">
          {task.steps.map((step, i) => <li key={i}>{step}</li>)}
        </ol>
      )}
      <label className="my-tasks-done">
        <input type="checkbox" checked={task.done === true} onChange={(e) => onDone(task, e.target.checked)} aria-label={`I've done this: ${task.title}`} />
        I've done this
      </label>
      <label className="my-tasks-notes-label" htmlFor={`task-${task.id}-notes`}>Notes for the Chief of Staff</label>
      <textarea aria-label={`Notes for the Chief of Staff: ${task.title}`}
        id={`task-${task.id}-notes`}
        className="my-tasks-notes"
        rows={4}
        maxLength={MAX_NOTE_LENGTH}
        value={notes}
        placeholder="Leave answers, hardware output, or anything I should know."
        onChange={(e) => queueNotes(e.target.value)}
      />
      <div className="pipe-actions my-tasks-actions">
        {ACTIONS.map((action) => {
          const already = task.action === action && task.column === ACTION_RESULTS[action].column;
          const label = action === 'approved' ? 'Approve' : action === 'killed' ? 'Kill' : 'Later';
          return (
            <button
              key={action}
              type="button"
              className={action === 'approved' ? 'primary' : action === 'killed' ? 'my-tasks-kill' : undefined}
              aria-label={`${label}: ${task.title}`}
              disabled={already}
              onClick={() => onAction(task, action)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </article>
  );
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
