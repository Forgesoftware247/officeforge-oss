import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isDatabaseConfigured, q } from '@/lib/db';
import { UUID_RE, getContactRecord } from '@/lib/crm';
import { normSlaDue } from '@/lib/tickets';
import { ContactEditForm, type Activity } from '@/components/Forms';
import RecordAssociations, {
  type AssociatedDeal,
  type AssociatedEnrollment,
  type AssociatedTicket,
} from '@/components/RecordAssociations';

export const dynamic = 'force-dynamic';

function DatabaseNotConfigured() {
  return (
    <section className="panel">
      <div className="heading">
        <div>
          <small>SETUP REQUIRED</small>
          <h1>Database not configured</h1>
        </div>
        <b className="pill">Demo</b>
      </div>
      <p className="notice">
        Oak Office is running, but it has no database yet. Set <code>DATABASE_URL</code> on the
        <code> officeforge-demo</code> Vercel project (the owner does this in the dashboard — never paste
        it into chat). Then rerun demo setup.
      </p>
    </section>
  );
}

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isDatabaseConfigured()) return <DatabaseNotConfigured />;
  if (!UUID_RE.test(id)) notFound();
  const record = await getContactRecord(id);
  if (!record) notFound();
  const companies = await q<{ id: string; name: string }>('SELECT id, name FROM companies ORDER BY name ASC');
  const c = record.contact;
  const deals = record.deals as unknown as AssociatedDeal[];
  const tickets = (record.tickets as unknown as Array<AssociatedTicket & { sla_due_at: unknown; is_overdue: boolean }>).map((t) => ({
    ...t,
    sla_due_at: normSlaDue(t.sla_due_at),
  }));
  const enrollments = record.enrollments as unknown as AssociatedEnrollment[];
  const activities: Activity[] = (record.activities as unknown as Array<Activity & { due_at: unknown; completed_at: unknown }>).map((a) => ({
    ...a,
    due_at: normSlaDue(a.due_at),
    completed_at: normSlaDue(a.completed_at),
  }));
  const contactLinks = [{ id: c.id, label: c.display_name }];
  return (
    <div>
      <p><Link href="/workspace">← Workspace</Link></p>
      <div className="heading">
        <div>
          <small>CONTACT</small>
          <h1>{c.display_name}</h1>
        </div>
        <b className="pill">Record</b>
      </div>
      <p className="dash-goal">
        {c.company_id && c.company_name ? (
          <><Link href={`/companies/${c.company_id}`}>{c.company_name}</Link>{' · '}</>
        ) : 'No company · '}
        {c.email ?? 'No email'} · {c.phone ?? 'No phone'}
        {c.attribution_campaign_name ? ` · via ${c.attribution_campaign_name}${c.attribution_source_key ? ` (${c.attribution_source_key})` : ''}` : ''}
      </p>
      <h2>Edit contact</h2>
      <ContactEditForm
        contact={{
          id: c.id,
          display_name: c.display_name,
          email: c.email,
          phone: c.phone,
          company_id: c.company_id,
        }}
        companies={companies}
      />
      <RecordAssociations
        deals={deals}
        tickets={tickets}
        enrollments={enrollments}
        activities={activities}
        activityContacts={contactLinks}
        activityForm={{
          companies: companies.map((co) => ({ id: co.id, label: co.name })),
          contacts: contactLinks,
          deals: deals.map((d) => ({ id: d.id, label: d.name })),
          tickets: tickets.map((t) => ({ id: t.id, label: t.title })),
          defaultContactId: c.id,
          defaultCompanyId: c.company_id ?? '',
        }}
      />
    </div>
  );
}
