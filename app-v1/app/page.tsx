import { isDatabaseConfigured } from '@/lib/db';
import { getDashboardSummary } from '@/lib/dashboard';
import { sampleDashboard } from '@/lib/sample-dashboard';
import KpiDashboard from '@/components/KpiDashboard';
import { SchemaNotInitialized } from '@/components/StateViews';
import { loadOrSetupRequired } from '@/lib/missing-schema.mjs';

export const dynamic = 'force-dynamic';

export default async function Home() {
  if (!isDatabaseConfigured()) {
    return <KpiDashboard data={sampleDashboard()} sample />;
  }
  // OF-BG-1: tables not created yet -> setup state, not a server error.
  const dashboard = await loadOrSetupRequired(() => getDashboardSummary());
  if (!dashboard.ok) return <SchemaNotInitialized what="the dashboard" />;
  return <KpiDashboard data={dashboard.value} />;
}
