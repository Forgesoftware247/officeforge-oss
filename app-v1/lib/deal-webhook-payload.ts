// Pure helpers for the deal.stage_changed webhook payload (Oak Office → Field Oak).
// Keep the field names in lockstep with Field Oak lib/officeforge-sync.ts parseDealEvent.
export function isWonStage(stage: string | null | undefined): boolean {
  const n = String(stage ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return n === 'won' || n === 'closed_won' || n === 'closedwon' || n === 'sold' || n === 'closed_sold';
}

export type DealStagePayload = {
  id: string;
  from_stage: string | null;
  to_stage: string;
  lost_reason: string | null;
  name: string | null;
  amount_cents: number | null;
  contact_id: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  company_name: string | null;
};

export function buildDealStagePayload(input: {
  id: string;
  from_stage: string | null;
  to_stage: string;
  lost_reason?: string | null;
  name?: string | null;
  amount_cents?: number | null;
  contact_id?: string | null;
  contact_name?: string | null;
  phone?: string | null;
  email?: string | null;
  company_name?: string | null;
}): DealStagePayload {
  return {
    id: input.id,
    from_stage: input.from_stage ?? null,
    to_stage: input.to_stage,
    lost_reason: input.lost_reason ?? null,
    name: input.name ?? null,
    amount_cents: input.amount_cents ?? null,
    contact_id: input.contact_id ?? null,
    contact_name: input.contact_name ?? null,
    phone: input.phone ?? null,
    email: input.email ?? null,
    company_name: input.company_name ?? null,
  };
}
