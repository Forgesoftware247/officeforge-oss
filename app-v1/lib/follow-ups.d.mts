export const DEFAULT_TZ: string;
export const DEFAULT_STALE_DAYS: number;
export function isFollowUpsEnabled(env?: Record<string, string | undefined>): boolean;
export function isFollowUpsPageHidden(pathname: string, env?: Record<string, string | undefined>): boolean;
export function localDay(instant: string | Date, tz?: string): string | null;
type TaskLike = { kind?: string; status?: string | null; due_at?: string | Date | null; title?: string | null };
export function bucketTasks<T extends TaskLike>(
  tasks: ReadonlyArray<T>, now: string | Date, tz?: string
): { overdue: T[]; today: T[]; week: T[]; later: T[]; no_date: T[] };
type DealLike = {
  name?: string | null; stage_key: string; created_at: string | Date;
  last_activity_at?: string | Date | null; next_task_due_at?: string | Date | null;
};
export function staleDeals<D extends DealLike>(
  deals: ReadonlyArray<D>, now: string | Date, staleDays?: number
): Array<D & { last_touch_at: string; days_quiet: number }>;
export function parseStaleDays(raw: unknown): number;
