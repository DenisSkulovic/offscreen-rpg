/*
 * Asks PostgreSQL what the connected `game_admin_allowance` login really is and may do,
 * including what it gets through PUBLIC, and compares that with the grant file
 * infra/development/admin-allowance-grants.sql. Local setup and the Admin API both run
 * this before trusting the login. It changes nothing.
 */

const ROLE = 'game_admin_allowance';
const DATABASE = 'game';

/*
 * One line per thing the login is or may do. The lines are compared exactly, so anything
 * extra (a table-wide grant, a membership, a new default privilege) is as wrong as
 * anything missing.
 */
const RIGHTS_QUERY = `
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
SELECT 'trigger on usage_admin_action' FROM pg_trigger
WHERE tgrelid = 'public.usage_admin_action'::regclass AND NOT tgisinternal
UNION ALL
SELECT 'usage_admin_action.' || attname || ' has a default or is required' FROM pg_attribute
WHERE attrelid = 'public.usage_admin_action'::regclass
  AND attname IN ('attempt_id', 'incident_id') AND (atthasdef OR attnotnull)
`;

/** The lines a correct login produces; the column rights are read from the grant file. */
export function expectedAllowanceRights(grantSql: string): string[] {
  const columnGrants = [
    ...grantSql.matchAll(
      new RegExp(
        `^GRANT (SELECT|INSERT) \\(([^)]*)\\) ON (\\w+) TO ${ROLE};$`,
        'gm',
      ),
    ),
  ];
  // The other two statements are CONNECT on the database and USAGE on schema public.
  if (grantSql.match(/^GRANT /gm)?.length !== columnGrants.length + 2) {
    throw new Error(
      'admin-allowance-grants.sql has a grant that cannot be checked',
    );
  }
  return [
    `connected as ${ROLE}/${ROLE} to ${DATABASE}`,
    'superuser=f inherit=f createrole=f createdb=f login=t replication=f bypassrls=f connections=2',
    `database ${DATABASE} CONNECT`,
    'schema public USAGE',
    ...columnGrants.flatMap(([, verb, columns = '', table]) =>
      columns
        .split(',')
        .map((column) => `column public.${table}.${column.trim()} ${verb}`),
    ),
  ];
}

/** What is wrong with the login; two empty lists mean it is exactly right. */
export async function compareAllowanceRights(
  /** Runs one query on a connection logged in as the allowance role. */
  query: (text: string) => Promise<readonly Record<string, unknown>[]>,
  grantSql: string,
): Promise<{ unexpected: string[]; missing: string[] }> {
  const actual = (await query(RIGHTS_QUERY)).map((row) => String(row.line));
  const expected = expectedAllowanceRights(grantSql);
  return {
    unexpected: actual.filter((line) => !expected.includes(line)),
    missing: expected.filter((line) => !actual.includes(line)),
  };
}
