// Follow-up queue helpers (pure; no DB, no clock — callers pass `now`).
// "Today" is a calendar day in the OFFICE time zone (default
// America/Chicago), not UTC, so a 7 PM task is not filed under tomorrow.
// Nothing here schedules, reminds, or sends anything.

export const DEFAULT_TZ = 'America/Chicago';
export const DEFAULT_STALE_DAYS = 14;

/** FF_FOLLOW_UPS=on turns the queue on. Anything else = off (default). */
export function isFollowUpsEnabled(env = process.env) {
  return String(env.FF_FOLLOW_UPS ?? '').trim().toLowerCase() === 'on';
}

/**
 * The queue page is hidden unless the flag is on. Callers use this to
 * answer 404 before the page's loading skeleton can commit a 200.
 * /api/follow-ups is a different path and is not matched here.
 */
export function isFollowUpsPageHidden(pathname, env = process.env) {
  const path = String(pathname ?? '').split('?')[0];
  if (path !== '/follow-ups' && !path.startsWith('/follow-ups/')) return false;
  return !isFollowUpsEnabled(env);
}

/** YYYY-MM-DD for an instant, in the given IANA time zone. */
export function localDay(instant, tz = DEFAULT_TZ) {
  const d = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(d.getTime())) return null;
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function dayDiff(a, b) {
  // a, b are YYYY-MM-DD; difference in whole calendar days (b - a).
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000);
}

/**
 * Bucket OPEN tasks: overdue (due instant already passed), today (due later
 * today, office time), week (next 1–7 days), later, no_date. Done tasks and
 * non-task activities are skipped. Each bucket is sorted by due_at, then title.
 */
export function bucketTasks(tasks, now, tz = DEFAULT_TZ) {
  const out = { overdue: [], today: [], week: [], later: [], no_date: [] };
  const nowMs = new Date(now).getTime();
  const today = localDay(now, tz);
  for (const t of tasks ?? []) {
    if (t.kind !== undefined && t.kind !== 'task') continue;
    if (t.status !== 'open') continue;
    if (!t.due_at) { out.no_date.push(t); continue; }
    const dueMs = new Date(t.due_at).getTime();
    if (Number.isNaN(dueMs)) { out.no_date.push(t); continue; }
    if (dueMs < nowMs) { out.overdue.push(t); continue; }
    const diff = dayDiff(today, localDay(t.due_at, tz));
    if (diff <= 0) out.today.push(t);
    else if (diff <= 7) out.week.push(t);
    else out.later.push(t);
  }
  const byDue = (a, b) =>
    (a.due_at ? new Date(a.due_at).getTime() : Infinity) - (b.due_at ? new Date(b.due_at).getTime() : Infinity) ||
    String(a.title ?? '').localeCompare(String(b.title ?? ''));
  for (const k of Object.keys(out)) out[k].sort(byDue);
  return out;
}

/**
 * Open deals (not won/lost) going cold: last touch (latest activity, or
 * the deal's created_at when it has none) at least `staleDays` days ago.
 * Deals with an OPEN task due in the future are not cold — someone has a
 * follow-up scheduled. Sorted coldest first; days_quiet is whole days.
 */
export function staleDeals(deals, now, staleDays = DEFAULT_STALE_DAYS) {
  const nowMs = new Date(now).getTime();
  const out = [];
  for (const d of deals ?? []) {
    if (d.stage_key === 'won' || d.stage_key === 'lost') continue;
    if (d.next_task_due_at && new Date(d.next_task_due_at).getTime() >= nowMs) continue;
    const touch = d.last_activity_at ?? d.created_at;
    const touchMs = new Date(touch).getTime();
    if (Number.isNaN(touchMs)) continue;
    const days = Math.floor((nowMs - touchMs) / 86_400_000);
    if (days >= staleDays) out.push({ ...d, last_touch_at: new Date(touchMs).toISOString(), days_quiet: days });
  }
  return out.sort((a, b) => b.days_quiet - a.days_quiet || String(a.name).localeCompare(String(b.name)));
}

/** Parse ?stale_days= : integer 1..365, else the default. */
export function parseStaleDays(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : DEFAULT_STALE_DAYS;
}
