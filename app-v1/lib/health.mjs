// Health report for the office screens.
// The database check reads pg_catalog only. It does not select from office
// tables and it does not call any function, so it cannot insert, update,
// or advance a sequence.

/** Tables the everyday screens read. A missing one breaks the dashboard or workspace. */
export const REQUIRED_DB_OBJECTS = Object.freeze([
  Object.freeze({ name: 'companies' }),
  Object.freeze({ name: 'contacts' }),
  Object.freeze({ name: 'sync_log' }),
  Object.freeze({ name: 'deal_stages' }),
  Object.freeze({ name: 'deals' }),
  Object.freeze({ name: 'boards' }),
  Object.freeze({ name: 'board_columns' }),
  Object.freeze({ name: 'board_items' }),
  Object.freeze({ name: 'ticket_stages' }),
  Object.freeze({ name: 'tickets' }),
  Object.freeze({ name: 'sequences' }),
  Object.freeze({ name: 'sequence_steps' }),
  Object.freeze({ name: 'sequence_enrollments' }),
  Object.freeze({ name: 'sequence_exit_events' }),
  Object.freeze({ name: 'sequence_step_progress' }),
  Object.freeze({ name: 'campaigns' }),
  Object.freeze({ name: 'intake_forms' }),
  Object.freeze({ name: 'intake_form_fields' }),
  Object.freeze({ name: 'form_submissions' }),
  Object.freeze({ name: 'activities' }),
]);

/** Catalog lookup only. $1 is the table names above. relkind r is an ordinary table. */
export const HEALTH_OBJECT_SQL = `select c.relname as name
from pg_catalog.pg_class c
join pg_catalog.pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname = any($1::text[])`;

/**
 * @param {{ version: string, commit: string | null, database: 'ok' | 'unavailable', present: readonly string[] }} input
 */
export function buildHealthReport(input) {
  const have = new Set(input.present);
  /** @type {Record<string, boolean>} */
  const objects = {};
  for (const obj of REQUIRED_DB_OBJECTS) {
    objects[obj.name] = input.database === 'ok' && have.has(obj.name);
  }
  const degraded = input.database !== 'ok' || REQUIRED_DB_OBJECTS.some((obj) => objects[obj.name] !== true);
  return {
    ok: !degraded,
    degraded,
    version: input.version,
    commit: input.commit,
    database: input.database,
    objects,
  };
}
