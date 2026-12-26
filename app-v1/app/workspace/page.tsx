import { EmptyState, SchemaNotInitialized } from '@/components/StateViews';
import { loadOrSetupRequired } from '@/lib/missing-schema.mjs';
import { formatUsdFromCents } from '@/lib/money.mjs';
import ExportLinks from '@/components/ExportLinks';
import Link from 'next/link';
import { isDatabaseConfigured, q } from '@/lib/db';
import { normDueDate } from '@/lib/boards';
import { normSlaDue, TICKET_SELECT } from '@/lib/tickets';
import { ACTIVITY_SELECT } from '@/lib/activities';
import { ENROLLMENT_SELECT } from '@/lib/sequences';
import { getCampaignAttribution } from '@/lib/marketing';
import { CompanyForm, ContactForm, DealForm, DealStageControl, BoardForm, BoardsView, TicketForm, TicketEditControl, ActivityForm, ActivityEditControl, SequenceForm, StepForm, StepOrderControl, EnrollmentForm, EnrollmentControls, ExitEventForm, CampaignForm, IntakeFormForm, IntakeFieldForm, TestIntakeForm, type BoardView, type Ticket, type Activity, type SequenceView, type EnrollmentView, type CampaignView, type IntakeFormView } from '@/components/Forms';

export const dynamic = 'force-dynamic';

type Company = { id: string; name: string; phone: string | null; website: string | null };
type Contact = { id: string; display_name: string; email: string | null; phone: string | null; company_id: string | null; company_name: string | null; attribution_campaign_name: string | null; attribution_source_key: string | null };
type SyncRow = { direction: string; kind: string; external_id: string | null; status: string; detail: string | null; created_at: string };
type Stage = { key: string; label: string; probability: number; sort_order: number };
type Deal = { id: string; name: string; stage_key: string; stage_label: string | null; stage_probability: number | null; amount_cents: number | null; lost_reason: string | null; company_name: string | null; contact_name: string | null; attribution_campaign_name: string | null; attribution_source_key: string | null };
type TicketStage = { key: string; label: string; sort_order: number };
type TicketRow = Omit<Ticket, 'sla_due_at'> & { sla_due_at: unknown; company_id: string | null; contact_id: string | null };
type ActivityRow = Omit<Activity, 'due_at' | 'completed_at'> & { due_at: unknown; completed_at: unknown };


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
        Oak Office is running, but it has no database yet. The demo cannot load contacts,
        deals, or boards until <code>DATABASE_URL</code> is set on the <code>officeforge-demo</code>
        Vercel project (Neon pooled connection string, Production and Preview).
        The owner should enter that value in the Vercel dashboard — never paste it into chat,
        email, or a document. After it is set, redeploy this preview and run demo setup.
      </p>
    </section>
  );
}

export default async function Home() {
  if (!isDatabaseConfigured()) return <DatabaseNotConfigured />;
  // OF-BG-1: every query below runs inside WorkspaceContent, so a missing
  // table (42P01) is caught here and shows the setup state; any other error
  // still reaches the route error boundary.
  const loaded = await loadOrSetupRequired(() => WorkspaceContent());
  if (!loaded.ok) return <SchemaNotInitialized what="the workspace" />;
  return loaded.value;
}

async function WorkspaceContent() {
  const companies = await q<Company>('SELECT id, name, phone, website FROM companies ORDER BY created_at ASC');
  const contacts = await q<Contact>(
    `SELECT c.id, c.display_name, c.email, c.phone, c.company_id, co.name AS company_name,
            ca.name AS attribution_campaign_name, c.attribution_source_key
     FROM contacts c LEFT JOIN companies co ON co.id = c.company_id
     LEFT JOIN campaigns ca ON ca.id = c.attribution_campaign_id
     ORDER BY c.created_at ASC`
  );
  const sync = await q<SyncRow>('SELECT direction, kind, external_id, status, detail, created_at FROM sync_log ORDER BY created_at DESC LIMIT 10');
  const stages = await q<Stage>('SELECT key, label, probability, sort_order FROM deal_stages ORDER BY sort_order ASC');
  const deals = await q<Deal>(
    `SELECT d.id, d.name, d.stage_key, s.label AS stage_label, s.probability AS stage_probability,
            d.amount_cents, d.lost_reason, co.name AS company_name, c.display_name AS contact_name,
            ca.name AS attribution_campaign_name, d.attribution_source_key
     FROM deals d LEFT JOIN deal_stages s ON s.key = d.stage_key
     LEFT JOIN companies co ON co.id = d.company_id
     LEFT JOIN contacts c ON c.id = d.contact_id
     LEFT JOIN campaigns ca ON ca.id = d.attribution_campaign_id
     ORDER BY d.created_at ASC`
  );
  const ticketStages = await q<TicketStage>('SELECT key, label, sort_order FROM ticket_stages ORDER BY sort_order ASC');
  // List view shares TICKET_SELECT with the API (lib/tickets.ts), so
  // the overdue definition (CLOSED_STAGES) cannot drift between them.
  const rawTickets = await q<TicketRow>(`${TICKET_SELECT} ORDER BY t.created_at ASC`);
  // pg returns TIMESTAMPTZ as a Date; client-component props must be
  // plain "YYYY-MM-DDTHH:mm" local wall-time strings (see normSlaDue).
  // Pick only the Ticket fields so TICKET_SELECT's extra id columns
  // (company_id/contact_id) don't leak into client props.
  const tickets: Ticket[] = rawTickets.map((t) => ({
    id: t.id, title: t.title, description: t.description, stage_key: t.stage_key,
    stage_label: t.stage_label, priority: t.priority, sla_due_at: normSlaDue(t.sla_due_at),
    is_overdue: t.is_overdue, company_name: t.company_name, contact_name: t.contact_name,
    assignee_id: t.assignee_id, assignee_name: t.assignee_name,
  }));
  const rawActivities = await q<ActivityRow>(`${ACTIVITY_SELECT} ORDER BY a.created_at DESC, a.id DESC`);
  const activities: Activity[] = rawActivities.map((a) => ({
    id: a.id, kind: a.kind, title: a.title, body: a.body, status: a.status,
    due_at: normSlaDue(a.due_at), completed_at: normSlaDue(a.completed_at),
    is_overdue: a.is_overdue, contact_id: a.contact_id, company_id: a.company_id,
    deal_id: a.deal_id, ticket_id: a.ticket_id, assignee_id: a.assignee_id,
    contact_name: a.contact_name, company_name: a.company_name,
    deal_name: a.deal_name, ticket_title: a.ticket_title, assignee_name: a.assignee_name,
  }));
  const sequenceRows = await q<{ id: string; name: string; description: string | null; step_count: number; enrollment_count: number }>(
    `SELECT s.id, s.name, s.description, s.created_at,
            (SELECT count(*)::int FROM sequence_steps st WHERE st.sequence_id = s.id) AS step_count,
            (SELECT count(*)::int FROM sequence_enrollments en WHERE en.sequence_id = s.id) AS enrollment_count
     FROM sequences s ORDER BY s.created_at ASC`
  );
  const sequences: SequenceView[] = [];
  for (const s of sequenceRows) {
    const steps = await q<SequenceView['steps'][number]>(
      `SELECT id, sequence_id, step_order, channel, delay_days, template, exit_condition
       FROM sequence_steps WHERE sequence_id = $1 ORDER BY step_order ASC, created_at ASC`,
      [s.id]
    );
    sequences.push({ ...s, steps });
  }
  const rawEnrollments = await q<EnrollmentView>(`${ENROLLMENT_SELECT} ORDER BY en.created_at ASC`);
  const enrollments: EnrollmentView[] = [];
  for (const en of rawEnrollments) {
    const steps = await q<EnrollmentView['steps'][number]>(
      `SELECT st.id, st.sequence_id, st.step_order, st.channel, st.delay_days, st.template, st.exit_condition,
              COALESCE(p.status, 'pending') AS progress_status
       FROM sequence_steps st
       LEFT JOIN sequence_step_progress p ON p.step_id = st.id AND p.enrollment_id = $1
       WHERE st.sequence_id = $2 ORDER BY st.step_order ASC, st.created_at ASC`,
      [en.id, en.sequence_id]
    );
    enrollments.push({ ...en, steps });
  }
  // O6 dashboard aggregates: computed live from the same rows the
  // sections below list (lib/dashboard.ts) — never stored, so the
  // widgets and the lists cannot drift.
  const boardRows = await q<{ id: string; name: string }>('SELECT id, name FROM boards ORDER BY created_at ASC');
  const boards: BoardView[] = [];
  for (const b of boardRows) {
    const columns = await q<{ key: string; label: string; sort_order: number }>(
      'SELECT key, label, sort_order FROM board_columns WHERE board_id = $1 ORDER BY sort_order ASC, key ASC',
      [b.id]
    );
    const rawItems = await q<BoardView['items'][number]>(
      `SELECT id, title, source_type, source_id, column_key, position, due_date
       FROM board_items WHERE board_id = $1 ORDER BY position ASC, created_at ASC`,
      [b.id]
    );
    // pg returns DATE as a Date object; client-component props must be
    // plain YYYY-MM-DD strings (see lib/boards.ts normDueDate).
    const items = rawItems.map((i) => ({ ...i, due_date: normDueDate(i.due_date) }));
    boards.push({ ...b, columns, items });
  }
  // O7 marketing: campaigns with read-time attribution (lib/marketing.ts),
  // forms with their fields, and recent submissions. Dates are DATE
  // columns, so pg returns Date objects — normalized like board due
  // dates before they reach client components.
  const campaignRows = await q<{ id: string; name: string; channel: string | null; status: string; start_date: unknown; end_date: unknown; budget_cents: number | null; attribution_source_key: string | null }>(
    'SELECT id, name, channel, status, start_date, end_date, budget_cents, attribution_source_key FROM campaigns ORDER BY created_at ASC'
  );
  const campaigns: CampaignView[] = [];
  for (const c of campaignRows) {
    campaigns.push({
      ...c,
      start_date: normDueDate(c.start_date),
      end_date: normDueDate(c.end_date),
      attribution: await getCampaignAttribution(c.id),
    });
  }
  const formRows = await q<{ id: string; campaign_id: string | null; name: string; description: string | null; create_deal: boolean; deal_stage_key: string | null; note_sequence_id: string | null }>(
    'SELECT id, campaign_id, name, description, create_deal, deal_stage_key, note_sequence_id FROM intake_forms ORDER BY created_at ASC'
  );
  const intakeForms: IntakeFormView[] = [];
  for (const f of formRows) {
    const fields = await q<IntakeFormView['fields'][number]>(
      `SELECT id, form_id, label, field_type, required, sort_order, condition_field_id, condition_value
       FROM intake_form_fields WHERE form_id = $1 ORDER BY sort_order ASC, created_at ASC`,
      [f.id]
    );
    const submissions = await q<IntakeFormView['submissions'][number]>(
      `SELECT s.id, s.normalized_email, s.contact_id, s.deal_id, s.submitted_at,
              c.display_name AS contact_name, d.name AS deal_name
       FROM form_submissions s
       LEFT JOIN contacts c ON c.id = s.contact_id
       LEFT JOIN deals d ON d.id = s.deal_id
       WHERE s.form_id = $1 ORDER BY s.submitted_at DESC LIMIT 10`,
      [f.id]
    );
    intakeForms.push({ ...f, fields, submissions });
  }
  return (
    <div>
      <div className="heading">
        <div>
          <small>RECORDS</small>
          <h1>Workspace</h1>
        </div>
        <b className="pill">All modules</b>
      </div>
      <p className="dash-goal">Contacts, activities (notes and tasks), deals, tickets, boards, sequences, marketing, and sync. The home Dashboard and the Pipeline board now live on their own pages. Activities are logged in the office — nothing is sent.</p>
      <ExportLinks />

      <h2>Companies ({companies.length})</h2>
      <CompanyForm />
      {companies.length === 0 && <EmptyState title="No companies yet">Add your first company above. Contacts and deals can be linked to it later.</EmptyState>}
      <ul>
        {companies.map((c) => (
          <li key={c.id}>
            <Link href={`/companies/${c.id}`}>{c.name}</Link>
            {c.phone ? ` — ${c.phone}` : ''}
            {c.website ? ` — ${c.website}` : ''}
          </li>
        ))}
      </ul>

      <h2>Contacts ({contacts.length})</h2>
      <ContactForm companies={companies} />
      {contacts.length === 0 && <EmptyState title="No contacts yet">Add a person above, with or without a company.</EmptyState>}
      <p><Link href="/contacts/duplicates">Review possible duplicate contacts →</Link></p>
      <ul>
        {contacts.map((c) => (
          <li key={c.id}>
            <Link href={`/contacts/${c.id}`}>{c.display_name}</Link>
            {c.company_id && c.company_name ? <> (<Link href={`/companies/${c.company_id}`}>{c.company_name}</Link>)</> : ''}
            {c.email ? ` — ${c.email}` : ''}
            {c.phone ? ` — ${c.phone}` : ''}
            {c.attribution_campaign_name ? ` — via ${c.attribution_campaign_name}${c.attribution_source_key ? ` (${c.attribution_source_key})` : ''}` : ''}
          </li>
        ))}
      </ul>

      <h2>Activities ({activities.length})</h2>
      <p className="dash-goal">Notes, tasks, calls, and meetings linked to a contact, company, deal, or ticket. Task overdue is computed at load (open + due date in the past). Nothing here sends email or text.</p>
      <ActivityForm
        companies={companies.map((c) => ({ id: c.id, label: c.name }))}
        contacts={contacts.map((c) => ({ id: c.id, label: c.display_name }))}
        deals={deals.map((d) => ({ id: d.id, label: d.name }))}
        tickets={tickets.map((tk) => ({ id: tk.id, label: tk.title }))}
      />
      {activities.length === 0 ? (
        <EmptyState title="No activities yet">Log a note, call, meeting, or task above. Nothing is sent.</EmptyState>
      ) : (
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
              <ActivityEditControl
                activity={a}
                contacts={contacts.map((c) => ({ id: c.id, label: c.display_name }))}
              />
            </li>
          ))}
        </ul>
      )}

      <h2>Deals ({deals.length})</h2>
      <DealForm companies={companies} />
      {deals.length === 0 && <EmptyState title="Your pipeline is empty">Create a deal above, then move it through the stages as work progresses.</EmptyState>}
      {stages.map((s) => {
        const inStage = deals.filter((d) => d.stage_key === s.key);
        return (
          <div key={s.key}>
            <h3>{s.label} — {s.probability}% ({inStage.length})</h3>
            {inStage.length === 0 ? (
              <p><small>No deals in this stage.</small></p>
            ) : (
              <ul>
                {inStage.map((d) => (
                  <li key={d.id}>
                    {d.name}
                    {d.company_name ? ` (${d.company_name})` : ''}
                    {d.amount_cents !== null ? ` — ${formatUsdFromCents(d.amount_cents)}` : ''}
                    {d.lost_reason ? ` — lost: ${d.lost_reason}` : ''}
                    {d.attribution_campaign_name ? ` — via ${d.attribution_campaign_name}${d.attribution_source_key ? ` (${d.attribution_source_key})` : ''}` : ''}
                    <DealStageControl dealId={d.id} currentStage={d.stage_key} stages={stages} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <h2>Tickets ({tickets.length})</h2>
      <TicketForm companies={companies} contacts={contacts} />
      {ticketStages.map((s) => {
        const inStage = tickets.filter((t) => t.stage_key === s.key);
        return (
          <div key={s.key}>
            <h3>{s.label} ({inStage.length})</h3>
            {inStage.length === 0 ? (
              <p><small>No tickets in this stage.</small></p>
            ) : (
              <ul>
                {inStage.map((t) => (
                  <li key={t.id}>
                    {t.title}
                    {t.company_name ? ` (${t.company_name})` : ''}
                    {t.contact_name ? ` — contact: ${t.contact_name}` : ''}
                    {t.assignee_name ? ` — assigned: ${t.assignee_name}` : ' — unassigned'}
                    {` — ${t.priority} priority`}
                    {t.sla_due_at ? ` — SLA due ${t.sla_due_at.replace('T', ' ')}` : ' — no SLA due'}
                    {t.is_overdue ? ' — ⚠ OVERDUE' : ''}
                    {t.description ? ` — ${t.description}` : ''}
                    <TicketEditControl ticket={t} stages={ticketStages} contacts={contacts} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      <h2>Sequences ({sequences.length})</h2>
      <SequenceForm />
      {sequences.length === 0 && <EmptyState title="No sequences yet">Create a sequence, then add steps. All previews are dry runs — nothing is sent.</EmptyState>}
      {sequences.map((s) => {
        // Effective exit set (QA #1): the union of non-NULL step exit
        // conditions — NULL steps contribute nothing, 'none' contributes
        // nothing. Only when EVERY step is NULL does the {reply,
        // booking} default apply. Per-step labels below say exactly that.
        const pinned = s.steps.filter((st) => st.exit_condition !== null);
        const kinds = new Set<string>();
        for (const st of pinned) {
          if (st.exit_condition === 'reply' || st.exit_condition === 'reply_or_booking') kinds.add('reply');
          if (st.exit_condition === 'booking' || st.exit_condition === 'reply_or_booking') kinds.add('booking');
        }
        const effective = pinned.length === 0
          ? 'reply or booking (sequence default — every step is default)'
          : kinds.size === 0
            ? 'nothing exits (every pinned step contributes no exit)'
            : [...kinds].sort().join(' or ');
        const stepExitLabel = (st: { exit_condition: string | null }) =>
          st.exit_condition === null
            ? 'no exit opinion — follows the sequence exit set'
            : st.exit_condition === 'none'
              ? 'contributes no exit'
              : st.exit_condition === 'reply_or_booking'
                ? 'exits on reply or booking'
                : `exits on ${st.exit_condition}`;
        return (
        <div key={s.id}>
          <h3>{s.name} — {s.steps.length} steps, {s.enrollment_count} enrollments</h3>
          {s.description ? <p><small>{s.description}</small></p> : null}
          {s.steps.length > 0 ? <p><small>Sequence exit set: {effective}</small></p> : null}
          <StepForm sequenceId={s.id} />
          {s.steps.length === 0 ? (
            <p><small>No steps yet.</small></p>
          ) : (
            <ul>
              {s.steps.map((st, i) => (
                <li key={st.id}>
                  Step {i + 1}: {st.channel} · +{st.delay_days}d
                  {` · ${stepExitLabel(st)}`}
                  {st.template ? ` — ${st.template}` : ''}
                  <StepOrderControl sequenceId={s.id} step={st} position={i + 1} />
                </li>
              ))}
            </ul>
          )}
        </div>
        );
      })}

      <h2>Enrollments ({enrollments.length})</h2>
      <EnrollmentForm sequences={sequences} contacts={contacts} deals={deals} />
      {enrollments.length === 0 && <EmptyState title="No enrollments yet">Once you have a contact and a sequence with steps, enroll the contact above.</EmptyState>}
      <p><small>Step previews below are dry runs only — no real message is ever sent.</small></p>
      <ul>
        {enrollments.map((en) => (
          <li key={en.id}>
            {en.contact_name ?? '—'} in &ldquo;{en.sequence_name ?? '—'}&rdquo;
            {en.deal_name ? ` (deal: ${en.deal_name})` : ''}
            {` — ${en.status} (${en.steps_done}/${en.step_count} steps done)`}
            {en.exit_reason ? ` — exited via ${en.exit_reason}${en.exit_note ? `: ${en.exit_note}` : ''}` : ''}
            <EnrollmentControls enrollment={en} />
            <ExitEventForm enrollmentId={en.id} disabled={en.status === 'exited'} />
            <ul>
              {en.steps.map((st, i) => (
                <li key={st.id}>
                  Step {i + 1}: {st.channel} · +{st.delay_days}d · {st.progress_status}
                  {st.template ? ` — ${st.template}` : ''}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <h2>Boards ({boards.reduce((n, b) => n + b.items.length, 0)} items)</h2>
      <BoardForm />
      <BoardsView boards={boards} />

      <h2>Marketing ({campaigns.length} campaigns, {intakeForms.length} intake forms)</h2>
      <p><small>Campaigns track intake forms; attribution below is computed live from form submissions at page load — submissions, contacts linked, deals created, and won deal value. No messages are ever sent from this demo; a noted follow-up sequence is a note only and is never executed.</small></p>
      <CampaignForm />
      {campaigns.map((c) => (
        <div key={c.id}>
          <h3>{c.name} — {c.channel ?? 'no channel'} · {c.status}</h3>
          <p><small>
            {c.start_date ? `from ${c.start_date}` : 'no start date'}
            {c.end_date ? ` to ${c.end_date}` : ''}
            {c.budget_cents !== null ? ` · budget ${formatUsdFromCents(c.budget_cents)}` : ' · no budget set'}
            {c.attribution_source_key ? ` · source key: ${c.attribution_source_key}` : ''}
          </small></p>
          <p><small>Attribution: {c.attribution.submissions} submission{c.attribution.submissions === 1 ? '' : 's'} · {c.attribution.contacts_linked} contact{c.attribution.contacts_linked === 1 ? '' : 's'} linked · {c.attribution.deals_created} deal{c.attribution.deals_created === 1 ? '' : 's'} created · {formatUsdFromCents(c.attribution.deals_won_value_cents)} won value.</small></p>
        </div>
      ))}
      <IntakeFormForm campaigns={campaigns} stages={stages} sequences={sequences} />
      {intakeForms.map((f) => (
        <div key={f.id}>
          <h3>{f.name}{f.campaign_id ? ` — campaign: ${campaigns.find((c) => c.id === f.campaign_id)?.name ?? f.campaign_id}` : ' — no campaign'}{f.create_deal ? ` · creates a deal in ${stages.find((s) => s.key === f.deal_stage_key)?.label ?? f.deal_stage_key ?? 'New'}` : ' · no deal routing'}{f.note_sequence_id ? ` · follow-up noted: ${sequences.find((s) => s.id === f.note_sequence_id)?.name ?? f.note_sequence_id} (noted only — nothing is sent)` : ''}</h3>
          {f.description ? <p><small>{f.description}</small></p> : null}
          <IntakeFieldForm form={f} />
          {f.fields.length === 0 ? (
            <p><small>No fields yet.</small></p>
          ) : (
            <ul>
              {f.fields.map((fd) => (
                <li key={fd.id}>
                  {fd.label} ({fd.field_type}){fd.required ? ' — required' : ''}
                  {fd.condition_field_id ? ` — shown only when “${f.fields.find((x) => x.id === fd.condition_field_id)?.label ?? fd.condition_field_id}” equals “${fd.condition_value}”` : ''}
                </li>
              ))}
            </ul>
          )}
          <TestIntakeForm form={f} />
          {f.submissions.length > 0 ? (
            <ul>
              {f.submissions.map((s) => (
                <li key={s.id}><small>
                  Submission {s.normalized_email ?? '(no email)'} — {s.contact_name ? `linked: ${s.contact_name}` : 'no contact linked'}{s.deal_name ? ` · deal: ${s.deal_name}` : ''} · {String(s.submitted_at)}
                </small></li>
              ))}
            </ul>
          ) : (
            <p><small>No submissions yet.</small></p>
          )}
        </div>
      ))}

      <h2>Field Oak sync log ({sync.length} recent)</h2>
      {sync.length === 0 ? (
        <p>No sync events yet. Field Oak posts job/estimate/invoice events to <code>/api/sync/fieldforge-push</code> (demo cookie or sync API key; failed entries retry on demand via <code>POST /api/sync/retry</code>, health via <code>GET /api/sync/reconciliation</code> · <code>POST /api/webhooks/deliver</code> (on-demand outbox drain — off unless OFFICE_WEBHOOK_DELIVERY, URL, and signing secret are set; HMAC-signed, never sends email)).</p>
      ) : (
        <ul>
          {sync.map((s, i) => (
            <li key={i}>{s.direction} · {s.kind} · {s.external_id ?? '—'} · {s.status}{s.detail ? ` · ${s.detail}` : ''}</li>
          ))}
        </ul>
      )}
      <p><small>API: <code>GET/POST /api/companies</code> · <code>GET/PATCH /api/companies/[id]</code> · <code>GET/POST /api/contacts</code> · <code>GET/PATCH /api/contacts/[id]</code> · <code>GET/POST /api/activities</code> · <code>GET/PATCH/DELETE /api/activities/[id]</code> (notes, tasks, calls, meetings — logged only, never sent) · <code>GET/POST /api/deals</code> · <code>PATCH /api/deals/[id]</code> · <code>GET /api/deal-stages</code> · <code>GET/POST /api/tickets</code> · <code>PATCH /api/tickets/[id]</code> · <code>GET /api/ticket-stages</code> · <code>GET/POST /api/boards</code> · <code>GET/PATCH/DELETE /api/boards/[id]</code> · <code>GET/POST /api/boards/[id]/items</code> · <code>PATCH/DELETE /api/boards/[id]/items/[itemId]</code> · <code>GET/POST /api/sequences</code> · <code>GET/PATCH/DELETE /api/sequences/[id]</code> · <code>GET/POST /api/sequences/[id]/steps</code> · <code>PATCH/DELETE /api/sequences/[id]/steps/[stepId]</code> · <code>GET/POST /api/enrollments</code> · <code>GET/PATCH/DELETE /api/enrollments/[id]</code> (DELETE blocked while done/skipped progress or exit events exist) · <code>POST /api/enrollments/[id]/exit-events</code> · <code>DELETE /api/enrollments/[id]/exit-events/[eventId]</code> (undoes a recorded event; status re-evaluates) · <code>POST /api/enrollments/[id]/dry-run</code> (dry run only — never sends) · <code>GET /api/sync</code> · <code>POST /api/sync/fieldforge-push</code> (job status pushes mirror to board items; demo cookie or sync API key) · <code>POST /api/sync/retry</code> (on-demand retry of failed entries, capped at 5 attempts per received entry — re-pushing the same external id creates a new entry with a fresh allowance; sync replays never duplicate, and ticket creation + webhook recording are transactional) · <code>GET /api/sync/reconciliation</code> (read-time report: totals, failed entries, orphaned/duplicate mappings, webhook outbox) · <code>GET /api/dashboard/summary</code> (read-only aggregates, computed at request time) · <code>GET/POST /api/campaigns</code> · <code>GET /api/campaigns/[id]/attribution</code> (read-time counts from submissions) · <code>GET/POST /api/intake-forms</code> · <code>GET /api/intake-forms/[id]</code> · <code>POST /api/intake-forms/[id]/fields</code> · <code>POST /api/intake-forms/[id]/submit</code> (demo intake — validates required + conditional-required fields, dedupes by form + normalized email, routes to contact/deal; no message is ever sent)</small></p>
    </div>
  );
}
