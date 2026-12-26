export function formatUsdFromCents(cents: unknown): string;
export function dollarsToCents(raw: unknown): number | null;
export function parseAmountCents(raw: unknown): { ok: true; value: number | null } | { ok: false; error: string };
