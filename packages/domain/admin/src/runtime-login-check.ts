/*
 * Asks PostgreSQL what the API's ordinary login is and may do, before the staff routes
 * are trusted to write their audit through it. Each returned line is one thing that is
 * wrong; an empty list is a correct login. It changes nothing.
 */

const ROLE = 'game_runtime';
const DATABASE = 'game';

const PROBLEMS_QUERY = `
WITH me AS (SELECT * FROM pg_roles WHERE rolname = current_user),
audit AS (SELECT to_regclass('admin.access_audit')::oid AS id),
finance AS (
  SELECT name, to_regclass(name)::oid AS id
  FROM unnest(ARRAY['public.usage_policy_revision', 'public.usage_admin_action']) AS name
)
SELECT 'not connected as ${ROLE} to ${DATABASE}' AS problem
WHERE session_user <> '${ROLE}' OR current_user <> '${ROLE}' OR current_database() <> '${DATABASE}'
UNION ALL
SELECT 'the login has superuser, role, database, replication or row-security powers'
FROM me WHERE rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls
UNION ALL
SELECT DISTINCT 'the login is a member of another role'
FROM pg_auth_members m, me WHERE m.member = me.oid
UNION ALL
SELECT 'the audit table is missing or cannot be inserted into (run: pnpm dev:migrate)'
FROM audit WHERE NOT coalesce(has_table_privilege(id, 'INSERT'), false)
UNION ALL
SELECT 'the audit table can be read, changed or emptied'
FROM audit WHERE has_any_column_privilege(id, 'SELECT, UPDATE')
  OR has_table_privilege(id, 'DELETE, TRUNCATE')
UNION ALL
SELECT name || ' can be written' FROM finance
WHERE has_any_column_privilege(id, 'INSERT, UPDATE') OR has_table_privilege(id, 'DELETE, TRUNCATE')
`;

export async function findRuntimeLoginProblems(
  /** Runs one query on a connection of the API's ordinary pool. */
  query: (text: string) => Promise<readonly Record<string, unknown>[]>,
): Promise<string[]> {
  return (await query(PROBLEMS_QUERY)).map((row) => String(row.problem));
}
