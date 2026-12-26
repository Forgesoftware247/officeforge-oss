export function emailKey(raw: unknown): string | null;
export function phoneKey(raw: unknown): string | null;
export function nameKey(raw: unknown): string | null;
export function findDuplicateGroups<T extends { display_name: string; email: string | null; phone: string | null }>(
  contacts: T[],
): Array<{ reasons: string[]; nameOnly: boolean; members: T[] }>;
