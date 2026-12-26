import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isDatabaseConfigured } from '@/lib/db';
import { UUID_RE, getCompanyRecord } from '@/lib/crm';
import { normSlaDue } from '@/lib/tickets';
import { CompanyEditForm, type Activity } from '@/components/Forms';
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

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isDatabaseConfigured()) return <DatabaseNotConfigured />;
  if (!UUID_RE.test(id)) notFound();
  const record = await getCompanyRecord(id);
  if (!record) notFound();
  const co = record.company;
  const contacts = record.contacts.map((c) => ({
    id: c.id,
    display_name: c.display_name,
    email: c.email,
    phone: c.phone,
  }));
  const deals = record.deals as unknown as AssociatedDeal[];
  const tickets = (record.tickets as unknown as Array<AssociatedTicket & { sla_due_at: unknown }>).map((t) => ({
    ...t,
    sla_due_at: normSlaDue(t.sla_due_at),
  }));
  const enrollments = record.enrollments as unknown as AssociatedEnrollment[];
  const activities: Activity[] = (record.activities as unknown as Array<Activity & { due_at: unknown; completed_at: unknown }>).map((a) => ({
    ...a,
    due_at: normSlaDue(a.due_at),
    completed_at: normSlaDue(a.completed_at),
  }));
  const contactLinks = contacts.map((c) => ({ id: c.id, label: c.display_name }));
  return (
    <div>
      <p><Link href="/workspace">← Workspace</Link></p>
      <div className="heading">
        <div>
          <small>COMPANY</small>
          <h1>{co.name}</h1>
        </div>
        <b className="pill">Record</b>
      </div>
      <p className="dash-goal">
        {co.phone ?? 'No phone'} · {co.website ?? 'No website'} · {contacts.length} contact{contacts.length === 1 ? '' : 's'}
      </p>
      <h2>Edit company</h2>
      <CompanyEditForm company={{ id: co.id, name: co.name, phone: co.phone, website: co.website }} />
      <RecordAssociations
        contacts={contacts}
        deals={deals}
        tickets={tickets}
        enrollments={enrollments}
        activities={activities}
        activityContacts={contactLinks}
        activityForm={{
          companies: [{ id: co.id, label: co.name }],
          contacts: contactLinks,
          deals: deals.map((d) => ({ id: d.id, label: d.name })),
          tickets: tickets.map((t) => ({ id: t.id, label: t.title })),
          defaultCompanyId: co.id,
        }}
      />
    </div>
  );
}
