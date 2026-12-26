import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BoardItemMove, ActivityEditControl, StepOrderControl } from '@/components/Forms';
// DELETE calls are stubbed: counted, and the matching row disappears on router.refresh(), like the real page.
// ?stale=1: refresh leaves the deleted row on screen (the live pages often do, and main does too), so the "Deleted." status stays.
(window as any).__deletes = 0; (window as any).__lastDeleted = null; (window as any).__log = [];
const realFetch = window.fetch;
window.fetch = (async (url: any, init: any) => { if (init?.method === 'DELETE') { (window as any).__deletes++; (window as any).__lastDeleted = String(url).split('/').pop(); return new Response('{}', { status: 200 }); } return realFetch(url, init); }) as any;
const cols = [{ key: 'todo', label: 'To Do' }, { key: 'doing', label: 'Doing' }, { key: 'done', label: 'Done' }];
const mk = (id: string, title: string) => ({ id, title, column_key: 'doing', source_type: null, source_id: null, due_date: null }) as any;
const act = (id: string, title: string) => ({ id, kind: 'task', title, body: null, status: 'open', due_at: '', completed_at: null, is_overdue: false, assignee_id: '' }) as any;
const step = (id: string, n: number, ch: string) => ({ id, sequence_id: 's1', step_order: n, channel: ch, delay_days: n, template: null, exit_condition: null }) as any;
function Page() {
  const [items, setItems] = useState([mk('i1', 'Call Harbor View HOA about the spring contract'), mk('i2', 'Order mulch'), mk('i3', 'Send revised quote')]);
  const [acts, setActs] = useState([act('a1', 'Send Andre the revised quote'), act('a2', 'Book site visit')]);
  const [steps, setSteps] = useState([step('t1', 0, 'email'), step('t2', 1, 'sms')]);
  useEffect(() => { (window as any).__refresh = () => { if (new URLSearchParams(location.search).has('stale')) return; const id = (window as any).__lastDeleted; setItems((x) => x.filter((r) => r.id !== id)); setActs((x) => x.filter((r) => r.id !== id)); setSteps((x) => x.filter((r) => r.id !== id)); }; }, []);
  return (
    <main>
      <header><div><strong>OFFICE<span>FORGE</span></strong><small>SAMPLE · HARNESS</small></div></header>
      <section>
        <div className="heading"><div><small>RECORDS</small><h1>Boards &amp; tasks</h1></div><b className="pill">Sample data</b></div>
        <h2>Board: Spring sales</h2>
        <ul id="board-list">{items.map((it) => <li key={it.id} id={`row-${it.id}`}>{it.title} <BoardItemMove boardId="b1" item={it} columns={cols} /></li>)}</ul>
        <h2>Activities</h2>
        <ul id="act-list">{acts.map((a) => <li key={a.id} id={`row-${a.id}`}><b>task</b> {a.title} <ActivityEditControl activity={a} contacts={[{ id: 'p1', label: 'Andre Chen' }]} /></li>)}</ul>
        <h3>Sequence: Welcome</h3>
        <ul id="step-list">{steps.map((s, i) => <li key={s.id} id={`row-${s.id}`}>Step {i + 1}: {s.channel} · +{s.delay_days}d<StepOrderControl sequenceId="s1" step={s} position={i + 1} /></li>)}</ul>
      </section>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Page />);
