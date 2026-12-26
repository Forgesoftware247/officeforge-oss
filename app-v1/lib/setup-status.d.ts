export type SetupItem = { id: string; label: string; ok: boolean; required: boolean; owner: string; detail: string; unblocks: string };
export function setupChecklist(
  env?: Record<string, string | undefined>,
  db?: { reachable?: boolean | null; schemaApplied?: boolean | null },
): { items: SetupItem[]; requiredMissing: number; ready: boolean };
