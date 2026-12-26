// /setup — one screen that says what Oak Office still needs, who has to do
// it, and what it unblocks. Shows only whether each setting is present,
// never a value. Behind the demo passcode like every other page.
import { isDatabaseConfigured, qOne } from '@/lib/db';
import { setupChecklist } from '@/lib/setup-status.mjs';

export const dynamic = 'force-dynamic';

async function probeDatabase(): Promise<{ reachable: boolean | null; schemaApplied: boolean | null }> {
  if (!isDatabaseConfigured()) return { reachable: null, schemaApplied: null };
  try {
    const r = await Promise.race([
      qOne<{ has_contacts: boolean }>(`select to_regclass('public.contacts') is not null as has_contacts`),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
    ]);
    return { reachable: true, schemaApplied: Boolean(r?.has_contacts) };
  } catch {
    // Never surface the driver error: it can echo the host or user name.
    return { reachable: false, schemaApplied: null };
  }
}

export default async function SetupPage() {
  const { items, requiredMissing, ready } = setupChecklist(process.env, await probeDatabase());
  return (
    <section>
      <div className="heading">
        <div>
          <small>SETUP</small>
          <h1>What Oak Office still needs</h1>
        </div>
        <b className="pill">{ready ? 'Ready' : `${requiredMissing} required missing`}</b>
      </div>
      <p className="notice">This page shows only whether each setting exists, never its value. Secrets are set in the Vercel dashboard, never in chat or email.</p>
      <div className="panel">
        <table className="setup-table">
          <thead><tr><th>Status</th><th>Setting</th><th>Detail</th><th>Who</th><th>Unblocks</th></tr></thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td><span className={`setup-dot ${i.ok ? 'ok' : i.required ? 'missing' : 'optional'}`}>{i.ok ? 'Done' : i.required ? 'Missing' : 'Optional'}</span></td>
                <td><b>{i.label}</b></td>
                <td>{i.detail}</td>
                <td>{i.owner}</td>
                <td>{i.unblocks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
