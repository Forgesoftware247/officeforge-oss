import { EmptyState } from '@/components/StateViews';
import { pipelineTotal } from '@/lib/pipeline-total.mjs';
import type { ReactNode } from 'react';
function money(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

export type PipelineDeal = {
  id: string;
  name: string;
  stage_key: string;
  amount_cents: number | string | null;
  company_name: string | null;
  contact_name?: string | null;
  lost_reason?: string | null;
};

export type PipelineStage = { key: string; label: string; probability: number };

export default function PipelineBoardView({
  stages, deals, sample = false, stageControl,
}: {
  stages: PipelineStage[];
  deals: PipelineDeal[];
  sample?: boolean;
  stageControl?: (deal: PipelineDeal) => ReactNode;
}) {
  return (
    <div className="dash">
      <div className="heading">
        <div>
          <small>DEALS</small>
          <h1>Pipeline</h1>
        </div>
        <b className="pill">{sample ? 'Sample layout' : `${deals.length} deals`}</b>
      </div>
      {sample && (
        <p className="notice" role="status">
          Sample pipeline for an HVAC and generator office. Read-only — no database is connected, so stage
          changes are not available.
        </p>
      )}
      {!sample && deals.length === 0 && <EmptyState title="Your pipeline is ready for its first deal">Add a deal below to start tracking it from new to won.</EmptyState>}
      {!sample && stages.length === 0 && <EmptyState title="Deal stages are not set up yet">The database is connected, but the stage list is empty. Run demo setup before adding deals.</EmptyState>}
      <div className="pipe-board" role="list" aria-label="Deal pipeline">
        {stages.map((s) => {
          const col = deals.filter((d) => d.stage_key === s.key);
          const total = pipelineTotal(col);
          return (
            <section className="pipe-col" key={s.key} role="listitem" aria-label={s.label}>
              <header>
                <h2>{s.label}</h2>
                <small>{col.length} · {s.probability}% · {money(total)}</small>
              </header>
              {col.length === 0 && <p className="dash-goal">No deals in this stage.</p>}
              {col.map((d) => (
                <article className="pipe-card" key={d.id}>
                  <b>{d.name}</b>
                  {d.company_name ? <small>{d.company_name}</small> : null}
                  {d.contact_name ? <small>{d.contact_name}</small> : null}
                  <p className="dash-money pipe-amt">{d.amount_cents == null ? 'Unpriced' : money(Number(d.amount_cents))}</p>
                  {d.lost_reason ? <small>Lost: {d.lost_reason}</small> : null}
                  {stageControl ? <div className="pipe-actions">{stageControl(d)}</div> : null}
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
