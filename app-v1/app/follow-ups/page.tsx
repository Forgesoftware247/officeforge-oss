import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isDatabaseConfigured } from '@/lib/db';
import { followUpsEnabled, loadFollowUps, type FollowUpTask } from '@/lib/follow-ups-db';
import { parseStaleDays } from '@/lib/follow-ups.mjs';

export const dynamic = 'force-dynamic';

const BUCKETS: Array<{ key: 'overdue' | 'today' | 'week' | 'later' | 'no_date'; label: string }> = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Due today' },
  { key: 'week', label: 'Next 7 days' },
  { key: 'later', label: 'Later' },
  { key: 'no_date', label: 'No due date' },
];

function recordLink(t: FollowUpTask) {
  if (t.deal_id) return <Link href="/pipeline">{t.deal_name ?? 'Deal'}</Link>;
  if (t.contact_id) return <Link href={`/contacts/${t.contact_id}`}>{t.contact_name ?? 'Contact'}</Link>;
  if (t.company_id) return <Link href={`/companies/${t.company_id}`}>{t.company_name ?? 'Company'}</Link>;
  return <span>{t.ticket_title ?? 'Ticket'}</span>;
}

function fmt(due: string | null, tz: string) {
  if (!due) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(due));
}

function dollars(cents: string | null) {
  if (cents === null) return '';
  return (Number(cents) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

export default async function FollowUpsPage({ searchParams }: { searchParams: Promise<{ stale_days?: string }> }) {
  if (!followUpsEnabled()) notFound();
  if (!isDatabaseConfigured()) {
    return <article className="dash-card"><h1>Follow-ups</h1><p>No database is configured yet.</p></article>;
  }
  const sp = await searchParams;
  const data = await loadFollowUps(new Date(), parseStaleDays(sp.stale_days));
  return (
    <>
      <h1>Follow-ups</h1>
      <p className="pill">Times shown in {data.tz}. Nothing here sends reminders.</p>
      {BUCKETS.map((b) => {
        const rows = data.tasks[b.key];
        return (
          <article key={b.key} className="dash-card" style={{ marginTop: 16 }}>
            <h2>{b.label} ({rows.length})</h2>
            {rows.length === 0 ? (
              <p>{b.key === 'overdue' ? 'Nothing overdue.' : 'None.'}</p>
            ) : (
              <ul>
                {rows.map((t) => (
                  <li key={t.id}>
                    <strong>{t.title ?? 'Task'}</strong> — {recordLink(t)}
                    {t.due_at ? <> · {fmt(t.due_at, data.tz)}</> : null}
                    {t.assignee_name ? <> · {t.assignee_name}</> : null}
                  </li>
                ))}
              </ul>
            )}
          </article>
        );
      })}
      <article className="dash-card" style={{ marginTop: 16 }}>
        <h2>Deals going cold ({data.cold_deals.length})</h2>
        <p>Open deals with no activity in {data.stale_days}+ days and no follow-up scheduled.</p>
        {data.cold_deals.length === 0 ? (
          <p>Every open deal has recent activity or a scheduled follow-up.</p>
        ) : (
          <ul>
            {data.cold_deals.map((d) => (
              <li key={d.id}>
                <strong>{d.name}</strong>{d.company_name ? <> — {d.company_name}</> : null} · {d.stage_label ?? d.stage_key}
                {d.amount_cents ? <> · {dollars(d.amount_cents)}</> : null} · quiet {d.days_quiet} days
              </li>
            ))}
          </ul>
        )}
      </article>
    </>
  );
}
