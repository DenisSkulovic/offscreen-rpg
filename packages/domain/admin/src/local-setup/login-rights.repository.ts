import type { Executor } from '@offscreen/db';
import { sql, type SQL } from 'drizzle-orm';
import { toDrizzle } from '../db/drizzle.mapper.js';
import { ALLOWANCE_ROLE, DATABASE, RUNTIME_ROLE } from './login.types.js';

/*
 * Asks PostgreSQL what the two database logins of local administration really are and
 * may do, including what they get through PUBLIC, inheritance or ownership. They change
 * nothing.
 */

/* Limits are changed only by the allowance login; the runtime login must not write them. */
const LIMIT_TABLES = [
  'public.usage_limit',
  'public.usage_limit_change',
  'public.usage_freeze_change',
];
/* Usage's other ledger tables: the runtime login writes them but never deletes, empties or triggers. */
const LEDGER_TABLES = [
  'public.usage_allocation',
  'public.usage_limit_window',
  'public.usage_meter',
  'public.usage_meter_day',
  'public.usage_operation_window',
];
const names = (tables: readonly string[]) =>
  sql`ARRAY[${sql.join(
    tables.map((table) => sql`${table}`),
    sql`, `,
  )}]`;

/*
 * The ordinary API login protects two boundaries: the audit, which it may only append
 * to, and the financial tables: the limits, which it may not write, and the ledger,
 * which it may not delete from, empty or give triggers (and whose operation windows it
 * may not update). This query refuses anything that breaks either; it is not an audit of
 * every privilege in the database.
 */
const RUNTIME_PROBLEMS = sql`
WITH me AS (SELECT * FROM pg_roles WHERE rolname = current_user),
audit AS (SELECT to_regclass('admin.access_audit')::oid AS id),
finance AS (
  SELECT name, to_regclass(name)::oid AS id
  FROM unnest(${names(LIMIT_TABLES)}) AS name
),
ledger AS (
  SELECT name, to_regclass(name)::oid AS id
  FROM unnest(${names(LEDGER_TABLES)}) AS name
)
SELECT ${`not connected as ${RUNTIME_ROLE} to ${DATABASE}`}::text AS problem
WHERE session_user <> ${RUNTIME_ROLE} OR current_user <> ${RUNTIME_ROLE}
  OR current_database() <> ${DATABASE}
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
SELECT 'the audit table can be read, changed, emptied, referenced or maintained'
FROM audit WHERE has_any_column_privilege(id, 'SELECT, UPDATE, REFERENCES')
  OR has_table_privilege(id, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
UNION ALL
SELECT 'the audit insert right can be passed on'
FROM audit WHERE has_any_column_privilege(id, 'INSERT WITH GRANT OPTION')
UNION ALL
SELECT name || ' can be written' FROM finance
WHERE has_any_column_privilege(id, 'INSERT, UPDATE')
  OR has_table_privilege(id, 'DELETE, TRUNCATE, TRIGGER')
UNION ALL
SELECT name || ' can be deleted from, emptied or given triggers' FROM ledger
WHERE has_table_privilege(id, 'DELETE, TRUNCATE, TRIGGER')
UNION ALL
SELECT name || ' can be updated' FROM ledger
WHERE name = 'public.usage_operation_window' AND has_any_column_privilege(id, 'UPDATE')
UNION ALL
SELECT c.oid::regclass::text || ' is owned by the login'
FROM pg_class c, me
WHERE c.relowner = me.oid
  AND c.oid IN (SELECT id FROM audit UNION ALL SELECT id FROM finance UNION ALL SELECT id FROM ledger)
UNION ALL
SELECT 'security definer function ' || f.oid::regprocedure::text || ' can be run'
FROM pg_proc f JOIN pg_namespace s ON s.oid = f.pronamespace
WHERE f.prosecdef AND s.nspname <> 'information_schema' AND s.nspname !~ '^pg_'
  AND has_function_privilege(f.oid, 'EXECUTE')
`;

/*
 * One line per thing the allowance login is or may do. The lines are compared exactly,
 * so anything extra (a table-wide grant, a membership, a new default privilege) is as
 * wrong as anything missing.
 */
const ALLOWANCE_RIGHTS = sql`
WITH me AS (SELECT * FROM pg_roles WHERE rolname = current_user),
user_schemas AS (
  SELECT oid, nspname FROM pg_namespace
  WHERE nspname <> 'information_schema' AND nspname !~ '^pg_'
),
relations AS (
  SELECT c.oid, c.relkind, s.nspname || '.' || c.relname AS name
  FROM pg_class c JOIN user_schemas s ON s.oid = c.relnamespace
)
SELECT 'connected as ' || session_user::text || '/' || current_user::text
  || ' to ' || current_database()::text AS line
UNION ALL
SELECT format('superuser=%s inherit=%s createrole=%s createdb=%s login=%s replication=%s bypassrls=%s connections=%s',
  rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit)
FROM me
UNION ALL
SELECT 'role membership' FROM pg_auth_members m, me WHERE me.oid IN (m.member, m.roleid)
UNION ALL
SELECT 'owns an object' FROM pg_shdepend d, me
WHERE d.refclassid = 'pg_authid'::regclass AND d.refobjid = me.oid AND d.deptype = 'o'
UNION ALL
SELECT 'default privilege' FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a, me
WHERE a.grantee = me.oid
UNION ALL
SELECT 'parameter privilege' FROM pg_parameter_acl p CROSS JOIN LATERAL aclexplode(p.paracl) a, me
WHERE a.grantee IN (me.oid, 0)
UNION ALL
SELECT 'database ' || d.datname || ' ' || p
FROM pg_database d, unnest(ARRAY['CONNECT', 'CREATE', 'TEMPORARY', 'CONNECT WITH GRANT OPTION']) p
WHERE d.datallowconn AND has_database_privilege(d.oid, p)
UNION ALL
SELECT 'schema ' || s.nspname || ' ' || p
FROM user_schemas s, unnest(ARRAY['USAGE', 'CREATE', 'USAGE WITH GRANT OPTION']) p
WHERE has_schema_privilege(s.oid, p)
UNION ALL
SELECT 'table ' || r.name || ' ' || p
FROM relations r, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) p
WHERE r.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_table_privilege(r.oid, p)
UNION ALL
SELECT 'column ' || r.name || '.' || a.attname || ' ' || p
FROM relations r
JOIN pg_attribute a ON a.attrelid = r.oid AND a.attnum > 0 AND NOT a.attisdropped,
unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES', 'SELECT WITH GRANT OPTION', 'INSERT WITH GRANT OPTION']) p
WHERE r.relkind IN ('r', 'p', 'v', 'm', 'f') AND has_column_privilege(r.oid, a.attnum, p)
UNION ALL
SELECT 'sequence ' || r.name FROM relations r
WHERE CASE WHEN r.relkind = 'S' THEN has_sequence_privilege(r.oid, 'USAGE, SELECT, UPDATE') ELSE false END
UNION ALL
SELECT 'security definer function ' || s.nspname || '.' || f.proname
FROM pg_proc f JOIN user_schemas s ON s.oid = f.pronamespace
WHERE f.prosecdef AND has_function_privilege(f.oid, 'EXECUTE')
UNION ALL
SELECT 'trigger on ' || tgrelid::regclass::text FROM pg_trigger
WHERE tgrelid IN (SELECT to_regclass(name) FROM unnest(${names([...LIMIT_TABLES, ...LEDGER_TABLES])}) AS name)
  AND NOT tgisinternal
`;

/** The catalogs of the database the given login is connected to. */
export class LoginRightsRepository {
  /** What breaks the two boundaries of the API's ordinary login. */
  listRuntimeProblems(db: Executor): Promise<string[]> {
    return this.readColumn(db, RUNTIME_PROBLEMS, 'problem');
  }

  async allowanceRoleExists(db: Executor): Promise<boolean> {
    const found = await this.readColumn(
      db,
      sql`SELECT 1 AS found FROM pg_catalog.pg_roles WHERE rolname = ${ALLOWANCE_ROLE}`,
      'found',
    );
    return found.length > 0;
  }

  /** One line per thing the connected allowance login is or may do. */
  listAllowanceRights(db: Executor): Promise<string[]> {
    return this.readColumn(db, ALLOWANCE_RIGHTS, 'line');
  }

  private async readColumn(
    db: Executor,
    query: SQL,
    name: string,
  ): Promise<string[]> {
    const { rows } = await toDrizzle(db).execute(query);
    return rows.map((row) => String(row[name]));
  }
}
