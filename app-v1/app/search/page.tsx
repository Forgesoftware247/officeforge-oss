import Link from 'next/link';
import { isDatabaseConfigured } from '@/lib/db';
import { searchAll, type SearchHit } from '@/lib/search';
import { MIN_QUERY } from '@/lib/search-query.mjs';

export const dynamic = 'force-dynamic';

const GROUPS: Array<[SearchHit['kind'], string]> = [['contact', 'Contacts'], ['company', 'Companies'], ['deal', 'Deals'], ['ticket', 'Tickets']];

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.q) ? sp.q[0] : sp.q ?? '';
  const configured = isDatabaseConfigured();
  const results = configured ? await searchAll(raw) : null;
  const query = results?.query ?? raw.trim();
  return (
    <div>
      <div className="heading">
        <div>
          <small>FIND ANYTHING</small>
          <h1>Search</h1>
        </div>
        <b className="pill">Press / anywhere</b>
      </div>
      {/* Plain GET form: works without JavaScript and keeps the query in the URL. */}
      <form role="search" action="/search" method="get" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '4px 0 16px' }}>
        <input
          type="search"
          name="q"
          defaultValue={query}
          autoFocus
          aria-label="Search contacts, companies, deals, and tickets"
          placeholder="Name, email, phone, company, deal, or ticket"
          style={{ flex: '1 1 260px', minHeight: 44, fontSize: 16 }}
        />
        <button type="submit" className="primary" style={{ minHeight: 44 }}>Search</button>
      </form>
      {!configured && <p className="notice">Search needs the database. It works once DATABASE_URL is set.</p>}
      {configured && query.length > 0 && query.length < MIN_QUERY && <p className="dash-goal">Type at least {MIN_QUERY} characters.</p>}
      {results && results.query.length >= MIN_QUERY && (
        <p className="dash-goal" role="status">
          {results.total === 0 ? <>No matches for &ldquo;{results.query}&rdquo;. Try part of a name, an email, or the last 4 digits of a phone.</> : <>{results.total} match{results.total === 1 ? '' : 'es'} for &ldquo;{results.query}&rdquo;</>}
        </p>
      )}
      {results && results.total > 0 && GROUPS.map(([kind, label]) => {
        const hits = results.groups[kind];
        if (hits.length === 0) return null;
        return (
          <section key={kind} className="dash-card" style={{ marginBottom: 12 }} aria-labelledby={`sr-${kind}`}>
            <h2 id={`sr-${kind}`}>{label} ({hits.length})</h2>
            <ul className="dash-list">
              {hits.map((h) => (
                <li key={h.id}>
                  <div>
                    <Link href={h.href}>{h.title}</Link>
                    {h.detail ? <small>{h.detail}</small> : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
