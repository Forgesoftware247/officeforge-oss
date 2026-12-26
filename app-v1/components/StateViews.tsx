import Link from 'next/link';
import type { ReactNode } from 'react';
import '@/app/states.css';

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state" role="status">
      <b>{title}</b>
      {children}
    </div>
  );
}

export function PageSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="visually-hidden">{label}…</span>
      <div className="skeleton skeleton-line" style={{ width: 90 }} aria-hidden="true" />
      <div className="skeleton skeleton-title" aria-hidden="true" />
      <div className="skeleton-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton skeleton-card" />)}
      </div>
      <div aria-hidden="true" style={{ marginTop: 16 }}>
        {[100, 92, 96, 70].map((w, i) => <div key={i} className="skeleton skeleton-line" style={{ width: `${w}%` }} />)}
      </div>
    </div>
  );
}

export function NotFoundView({ what = 'page' }: { what?: string }) {
  return (
    <section className="state-panel" aria-labelledby="nf-title">
      <div className="state-icon" aria-hidden="true">?</div>
      <span className="state-kicker">NOT FOUND</span>
      <h1 id="nf-title">That {what} isn&apos;t here</h1>
      <p>It may have been removed, or the link is wrong. Nothing was changed.</p>
      <div className="state-actions">
        <Link href="/workspace">Go to Workspace</Link>
        <Link href="/">Dashboard</Link>
      </div>
    </section>
  );
}

// OF-BG-1: shown on data pages when the database answers but the Oak Business
// Systems Office tables have not been created yet (Postgres 42P01). It only
// points to /setup; creating the tables writes to the database and stays a
// separate, approved step.
export function SchemaNotInitialized({ what = 'this page' }: { what?: string }) {
  return (
    <section className="state-panel" role="status" aria-labelledby="schema-title">
      <div className="state-icon" aria-hidden="true">i</div>
      <span className="state-kicker">SETUP REQUIRED</span>
      <h1 id="schema-title">Office tables aren&apos;t set up yet</h1>
      <p>
        The database is connected, but the Oak Office tables have not been created,
        so there are no records to show on {what} yet. Nothing is broken and nothing was changed.
        Creating the tables writes to the database and needs the owner&apos;s OK.
      </p>
      <div className="state-actions">
        <Link href="/setup">Open setup checklist</Link>
        <Link href="/tasks">Go to Tasks</Link>
      </div>
    </section>
  );
}
