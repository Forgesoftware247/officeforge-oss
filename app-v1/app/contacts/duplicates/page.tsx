import Link from 'next/link';
import { isDatabaseConfigured, q } from '@/lib/db';
import { findDuplicateGroups } from '@/lib/dedupe.mjs';

export const dynamic = 'force-dynamic';

type Row = {
  id: string; display_name: string; email: string | null; phone: string | null; company_name: string | null;
  created_at: Date; deal_count: number; ticket_count: number; activity_count: number;
};

const fmtDate = (d: Date) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/Chicago' }).format(d);

// Read-only review list. Nothing on this page merges, edits, or deletes:
// the office opens each record and decides. A guided merge is a follow-up.
export default async function DuplicatesPage() {
  if (!isDatabaseConfigured()) {
    return <p className="notice">Duplicate review needs the database. It works once DATABASE_URL is set.</p>;
  }
  const rows = await q<Row>(
    `SELECT c.id, c.display_name, c.email, c.phone, co.name AS company_name, c.created_at,
            (SELECT count(*)::int FROM deals d WHERE d.contact_id = c.id) AS deal_count,
            (SELECT count(*)::int FROM tickets t WHERE t.contact_id = c.id) AS ticket_count,
            (SELECT count(*)::int FROM activities a
              WHERE a.contact_id = c.id
                 OR a.deal_id IN (SELECT id FROM deals WHERE contact_id = c.id)
                 OR a.ticket_id IN (SELECT id FROM tickets WHERE contact_id = c.id)) AS activity_count
     FROM contacts c LEFT JOIN companies co ON co.id = c.company_id
     ORDER BY c.created_at ASC`,
  );
  const groups = findDuplicateGroups(rows);
  const strong = groups.filter((g) => !g.nameOnly).length;
  return (
    <div>
      <p><Link href="/workspace">← Workspace</Link></p>
      <div className="heading">
        <div>
          <small>CLEAN UP</small>
          <h1>Possible duplicate contacts</h1>
        </div>
        <b className="pill">{groups.length === 0 ? 'None found' : `${groups.length} group${groups.length === 1 ? '' : 's'}`}</b>
      </div>
      <p className="dash-goal">
        Checks {rows.length} contacts for the same email (Gmail dots and +tags ignored), the same phone in any format, or the same name.
        Review only: nothing here changes a record. Open each one to decide which to keep.
      </p>
      {groups.length === 0 && <p className="notice" role="status">No likely duplicates. Nice and clean.</p>}
      {groups.length > 0 && (
        <p className="dash-goal" role="status">{strong} strong match{strong === 1 ? '' : 'es'} (email or phone) and {groups.length - strong} name-only match{groups.length - strong === 1 ? '' : 'es'}, which may be different people.</p>
      )}
      {groups.map((g, gi) => (
        <section key={gi} className="dash-card" style={{ marginBottom: 12 }} aria-labelledby={`dup-${gi}`}>
          <h2 id={`dup-${gi}`} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {g.members.length} contacts
            {g.reasons.map((r) => (
              <span key={r} className="pill" style={g.nameOnly ? undefined : { background: '#fff5e8', color: '#75461d' }}>{r}</span>
            ))}
          </h2>
          <ul className="dash-list">
            {g.members.map((m, i) => (
              <li key={m.id}>
                <div>
                  <Link href={`/contacts/${m.id}`}>{m.display_name}</Link>
                  {i === 0 ? <span className="pill" style={{ marginLeft: 8 }}>Oldest</span> : null}
                  <small>{[m.company_name, m.email, m.phone].filter(Boolean).join(' · ') || 'No company, email, or phone'}</small>
                  <small>Added {fmtDate(new Date(m.created_at))} · {Number(m.deal_count)} deal{Number(m.deal_count) === 1 ? '' : 's'} · {Number(m.ticket_count)} ticket{Number(m.ticket_count) === 1 ? '' : 's'} · {Number(m.activity_count)} activit{Number(m.activity_count) === 1 ? 'y' : 'ies'}</small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
