import { isDatabaseConfigured, q } from '@/lib/db';
import { DealForm, DealStageControl } from '@/components/Forms';
import PipelineBoardView from '@/components/PipelineBoardView';
import { SAMPLE_DEALS, SAMPLE_STAGES } from '@/lib/sample-dashboard';
import { SchemaNotInitialized } from '@/components/StateViews';
import { loadOrSetupRequired } from '@/lib/missing-schema.mjs';

export const dynamic = 'force-dynamic';

type Company = { id: string; name: string; phone: string | null; website: string | null };
type Stage = { key: string; label: string; probability: number; sort_order: number };
type Deal = {
  id: string; name: string; stage_key: string; amount_cents: number | null;
  lost_reason: string | null; company_name: string | null; contact_name: string | null;
};

export default async function PipelinePage() {
  if (!isDatabaseConfigured()) {
    return <PipelineBoardView stages={SAMPLE_STAGES} deals={SAMPLE_DEALS} sample />;
  }
  // OF-BG-1: tables not created yet -> setup state, not a server error.
  const loaded = await loadOrSetupRequired(async () => {
    const companies = await q<Company>('SELECT id, name, phone, website FROM companies ORDER BY created_at ASC');
    const stages = await q<Stage>('SELECT key, label, probability, sort_order FROM deal_stages ORDER BY sort_order ASC');
    const deals = await q<Deal>(
      `SELECT d.id, d.name, d.stage_key, d.amount_cents, d.lost_reason,
              co.name AS company_name, c.display_name AS contact_name
       FROM deals d
       LEFT JOIN companies co ON co.id = d.company_id
       LEFT JOIN contacts c ON c.id = d.contact_id
       ORDER BY d.created_at ASC`,
    );
    return { companies, stages, deals };
  });
  if (!loaded.ok) return <SchemaNotInitialized what="the pipeline" />;
  const { companies, stages, deals } = loaded.value;
  return (
    <>
      <PipelineBoardView
        stages={stages}
        deals={deals}
        stageControl={(d) => (
          <DealStageControl dealId={d.id} currentStage={d.stage_key} stages={stages} />
        )}
      />
      <article className="dash-card" style={{ marginTop: 16 }}>
        <h2>New deal</h2>
        <DealForm companies={companies} />
      </article>
    </>
  );
}
