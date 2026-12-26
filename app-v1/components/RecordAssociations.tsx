import Link from 'next/link';
import { ActivityEditControl, ActivityForm, type Activity, type ActivityLink } from '@/components/Forms';

function money(cents: number | null): string {
  if (cents === null || cents === undefined) return 'unpriced';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export type AssociatedDeal = {
  id: string;
  name: string;
  stage_label: string | null;
  amount_cents: number | null;
  lost_reason: string | null;
  company_name: string | null;
  contact_name: string | null;
  contact_id?: string | null;
  company_id?: string | null;
};

export type AssociatedTicket = {
  id: string;
  title: string;
  stage_label: string | null;
  priority: string;
  sla_due_at: string | null;
  is_overdue: boolean;
  company_name: string | null;
  contact_name: string | null;
  assignee_name: string | null;
};

export type AssociatedEnrollment = {
  id: string;
  sequence_name: string | null;
  contact_name: string | null;
  deal_name: string | null;
  status: string;
  exit_reason: string | null;
  step_count: number;
  steps_done: number;
};

export type AssociatedContact = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
};

export default function RecordAssociations({
  contacts,
  deals,
  tickets,
  enrollments,
  activities,
  activityForm,
  activityContacts,
}: {
  contacts?: AssociatedContact[];
  deals: AssociatedDeal[];
  tickets: AssociatedTicket[];
  enrollments: AssociatedEnrollment[];
  activities: Activity[];
  activityForm: {
    companies: ActivityLink[];
    contacts: ActivityLink[];
    deals: ActivityLink[];
    tickets: ActivityLink[];
    defaultContactId?: string;
    defaultCompanyId?: string;
  };
  activityContacts: ActivityLink[];
}) {
  return (
    <>
      {contacts && (
        <>
          <h2>Contacts ({contacts.length})</h2>
          {contacts.length === 0 ? <p><small>No contacts at this company.</small></p> : (
            <ul>
              {contacts.map((c) => (
                <li key={c.id}>
                  <Link href={`/contacts/${c.id}`}>{c.display_name}</Link>
                  {c.email ? ` — ${c.email}` : ''}
                  {c.phone ? ` — ${c.phone}` : ''}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <h2>Deals ({deals.length})</h2>
      {deals.length === 0 ? <p><small>No deals on this record.</small></p> : (
        <ul>
          {deals.map((d) => (
            <li key={d.id}>
              {d.name}
              {d.stage_label ? ` — ${d.stage_label}` : ''}
              {` — ${money(d.amount_cents)}`}
              {d.lost_reason ? ` — lost: ${d.lost_reason}` : ''}
              {d.company_id && d.company_name ? (
                <> — <Link href={`/companies/${d.company_id}`}>{d.company_name}</Link></>
              ) : null}
              {d.contact_id && d.contact_name ? (
                <> — <Link href={`/contacts/${d.contact_id}`}>{d.contact_name}</Link></>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <h2>Tickets ({tickets.length})</h2>
      {tickets.length === 0 ? <p><small>No tickets on this record.</small></p> : (
        <ul>
          {tickets.map((t) => (
            <li key={t.id}>
              {t.title}
              {t.stage_label ? ` — ${t.stage_label}` : ''}
              {` — ${t.priority} priority`}
              {t.sla_due_at ? ` — SLA due ${t.sla_due_at.replace('T', ' ')}` : ' — no SLA due'}
              {t.is_overdue ? ' — ⚠ OVERDUE' : ''}
              {t.assignee_name ? ` — assigned: ${t.assignee_name}` : ''}
              {t.contact_name ? ` — contact: ${t.contact_name}` : ''}
              {t.company_name ? ` — company: ${t.company_name}` : ''}
            </li>
          ))}
        </ul>
      )}

      <h2>Sequence enrollments ({enrollments.length})</h2>
      <p className="dash-goal">Follow-up sequences are logged here. Steps are dry-run only — nothing is sent.</p>
      {enrollments.length === 0 ? <p><small>No enrollments on this record.</small></p> : (
        <ul>
          {enrollments.map((e) => (
            <li key={e.id}>
              {e.sequence_name ?? 'Sequence'}
              {e.contact_name ? ` — ${e.contact_name}` : ''}
              {e.deal_name ? ` — deal: ${e.deal_name}` : ''}
              {` — ${e.status}`}
              {e.exit_reason ? ` — exited: ${e.exit_reason}` : ''}
              {` — ${e.steps_done}/${e.step_count} steps`}
            </li>
          ))}
        </ul>
      )}

      <h2>Activities ({activities.length})</h2>
      <p className="dash-goal">Notes, tasks, calls, and meetings on this record. Nothing here sends email or text.</p>
      <ActivityForm {...activityForm} />
      {activities.length === 0 ? <p><small>No activities yet.</small></p> : (
        <ul>
          {activities.map((a) => (
            <li key={a.id}>
              {a.kind}
              {a.title ? ` — ${a.title}` : ''}
              {a.body ? ` — ${a.body}` : ''}
              {a.kind === 'task' ? ` — ${a.status}` : ''}
              {a.due_at ? ` — due ${a.due_at.replace('T', ' ')}` : ''}
              {a.is_overdue ? ' — ⚠ OVERDUE' : ''}
              {a.contact_name ? ` — contact: ${a.contact_name}` : ''}
              {a.company_name ? ` — company: ${a.company_name}` : ''}
              {a.deal_name ? ` — deal: ${a.deal_name}` : ''}
              {a.ticket_title ? ` — ticket: ${a.ticket_title}` : ''}
              {a.assignee_name ? ` — assigned: ${a.assignee_name}` : ''}
              <ActivityEditControl activity={a} contacts={activityContacts} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
