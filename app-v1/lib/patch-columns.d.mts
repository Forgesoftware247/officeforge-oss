export const CONTACT_PATCH_COLUMNS: readonly ['display_name', 'email', 'phone', 'company_id'];
export const COMPANY_PATCH_COLUMNS: readonly ['name', 'phone', 'website'];
export function presentColumns<K extends string>(body: unknown, allowed: readonly K[]): K[];
export function activityColumnsToWrite(body: unknown): string[];
