// Which columns a PATCH is allowed to write. Omitted fields stay as they
// are in the database, so two people editing different fields at the same
// time do not put each other's changes back.
//
// Activity status/kind changes also rewrite the derived task columns
// (status, due date, completed_at). A title-only edit does not.

export const CONTACT_PATCH_COLUMNS = ['display_name', 'email', 'phone', 'company_id'];
export const COMPANY_PATCH_COLUMNS = ['name', 'phone', 'website'];

export function presentColumns(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return allowed.filter((key) => Object.prototype.hasOwnProperty.call(body, key));
}

const ACTIVITY_INPUT = ['kind', 'title', 'body', 'status', 'due_at', 'contact_id', 'company_id', 'deal_id', 'ticket_id', 'assignee_id'];
const ACTIVITY_ORDER = ['kind', 'title', 'body', 'status', 'due_at', 'completed_at', 'contact_id', 'company_id', 'deal_id', 'ticket_id', 'assignee_id'];

export function activityColumnsToWrite(body) {
  const cols = new Set(presentColumns(body, ACTIVITY_INPUT));
  if (cols.has('kind')) {
    cols.add('status');
    cols.add('due_at');
    cols.add('completed_at');
  }
  if (cols.has('status')) cols.add('completed_at');
  return ACTIVITY_ORDER.filter((key) => cols.has(key));
}
