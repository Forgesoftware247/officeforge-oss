import type { DashboardSummary } from '@/lib/dashboard';

function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export default function KpiDashboard({
  data, sample = false,
}: { data: DashboardSummary; sample?: boolean }) {
  const maxStage = Math.max(1, ...data.pipeline.stages.map((s) => s.total_cents));
  return (
    <div className="dash">
      <div className="heading">
        <div>
          <small>OFFICE HOME</small>
          <h1>Dashboard</h1>
        </div>
        <b className="pill">{sample ? 'Sample layout' : 'Live demo data'}</b>
      </div>
      {sample && (
        <p className="notice" role="status">
          Database not configured. This is a sample HVAC and generator office layout so you can
          see the dashboard design. Set <code>DATABASE_URL</code> on the officeforge-demo Vercel
          project in the dashboard (never paste it in chat), then rerun demo setup. These numbers are not real.
        </p>
      )}
      {!sample && (
        <p className="dash-goal">Computed from demo records at load · {data.generated_at}</p>
      )}

      <section className="dash-kpis" aria-label="Pipeline and workload">
        <article className="dash-card">
          <small>Open pipeline</small>
          <strong className="dash-money">{money(data.pipeline.open_total_cents)}</strong>
          <p className="dash-goal">{data.pipeline.open_count} open deals</p>
        </article>
        <article className="dash-card">
          <small>Won</small>
          <strong className="dash-money">{money(data.pipeline.won_total_cents)}</strong>
          <p className="dash-goal">{data.pipeline.won_count} won</p>
        </article>
        <article className="dash-card">
          <small>Weighted pipeline</small>
          <strong className="dash-money">{money(data.pipeline.weighted_total_cents)}</strong>
          <p className="dash-goal">Amount × stage probability</p>
        </article>
        <article className="dash-card">
          <small>Workload</small>
          <strong className="dash-money">{data.workload.overdue_count}</strong>
          <p className="dash-goal">overdue of {data.workload.ticket_count} tickets</p>
        </article>
        <article className="dash-card">
          <small>Open tasks</small>
          <strong className="dash-money">{data.workload.open_task_count}</strong>
          <p className="dash-goal">{data.workload.overdue_task_count} overdue</p>
        </article>
      </section>

      <div className="dash-grid">
        <article className="dash-card dash-span-2">
          <h2>Pipeline by stage</h2>
          <div className="chart-bars" role="img" aria-label="Pipeline amounts by stage">
            {data.pipeline.stages.map((s) => (
              <div className="chart-bar-row" key={s.stage_key}>
                <span className="chart-bar-label">{s.stage_label}</span>
                <span className="chart-bar-track">
                  <span className="chart-bar-fill" style={{ width: `${Math.max(2, (s.total_cents / maxStage) * 100)}%` }} />
                </span>
                <span className="chart-bar-value">{s.deal_count} · {money(s.total_cents)}</span>
              </div>
            ))}
          </div>
          {data.pipeline.unpriced_count > 0 && (
            <p className="dash-goal">{data.pipeline.unpriced_count} unpriced deal{data.pipeline.unpriced_count === 1 ? '' : 's'} excluded from totals.</p>
          )}
        </article>

        <article className="dash-card">
          <h2>Tickets</h2>
          <ul className="dash-list">
            {data.workload.tickets_by_stage.map((s) => (
              <li key={s.stage_key}>
                <div>
                  <b>{s.stage_label}</b>
                  <small>{s.overdue_count > 0 ? `${s.overdue_count} overdue` : 'On track'}</small>
                </div>
                <span>{s.ticket_count}</span>
              </li>
            ))}
          </ul>
          <p className="dash-goal">{data.workload.open_tickets_without_sla} open tickets have no SLA date.</p>
          <p className="dash-goal">{data.workload.open_task_count} open tasks · {data.workload.overdue_task_count} overdue. Tasks are logged office work — nothing is sent.</p>
        </article>

        <article className="dash-card">
          <h2>Boards</h2>
          <ul className="dash-list">
            {data.workload.boards.length === 0 && <li>No boards yet.</li>}
            {data.workload.boards.map((b) => (
              <li key={b.board_id}>
                <div>
                  <b>{b.board_name}</b>
                  <small>{b.by_column.map((c) => `${c.column_label}: ${c.item_count}`).join(' · ')}</small>
                </div>
                <span>{b.item_count}</span>
              </li>
            ))}
          </ul>
        </article>

        <article className="dash-card dash-span-2">
          <h2>Timings</h2>
          <p className="dash-goal">{data.timings.note}</p>
          <ul className="dash-list">
            <li><div><b>Deal age</b><small>{data.timings.deal_age_days_by_stage.map((r) => `${r.label}: ${r.avg_age_days ?? '—'}d (${r.count})`).join(' · ') || 'No deals yet'}</small></div></li>
            <li><div><b>Ticket age</b><small>{data.timings.ticket_age_days_by_stage.map((r) => `${r.label}: ${r.avg_age_days ?? '—'}d (${r.count})`).join(' · ') || 'No tickets yet'}</small></div></li>
            <li><div><b>SLA lead / overdue</b><small>{data.timings.ticket_sla_lead_days_avg ?? '—'}d avg lead · overdue avg {data.timings.overdue_avg_days ?? '—'}d</small></div></li>
          </ul>
        </article>
      </div>
    </div>
  );
}
