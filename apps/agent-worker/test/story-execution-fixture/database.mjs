// D06 E1 guarded disposable PostgreSQL setup (14 T02; test-only, no ordinary app activation).
// Order: authorization and lease recheck, read-only preflight over the migration role (identity, roles, fresh DB, no
// borrowers, no pre-existing runtime privilege), journal intent, canonical migration, fixture DDL, fixed grants,
// then an effective-privilege proof. No role creation, no repair or revoke of foreign privilege: any mismatch refuses
// and leaves the target intact. The runtime role is never connected here; every check uses the migration session.
// All process, file and database seams are injected so this module can be proven offline.
import * as nodeFs from 'node:fs';
import { createHash } from 'node:crypto';
import { TargetRefusal } from './target.mjs';
import {
  CANONICAL_D06_RELATIONS,
  FIXTURE_RELATIONS,
  readFixtureSchemaSql,
} from './schema.mjs';

/** The only refusal codes preflight may journal; anything else is recorded as the generic failure code. */
export const PREFLIGHT_REFUSAL_CODES = Object.freeze([
  'db-session-identity-mismatch',
  'db-owner-not-migration-role',
  'db-role-identity-mismatch',
  'db-runtime-role-privileged',
  'db-runtime-role-membership',
  'db-runtime-role-owns-objects',
  'db-not-fresh',
  'db-other-borrowers',
  'db-privilege-unreadable',
  'db-runtime-excess-privilege',
  'db-runtime-preexisting-grant',
  'db-relation-owner',
  'db-identifier-invalid',
]);
export const PREFLIGHT_GENERIC_FAILURE = 'preflight-failed';

export const DATABASE_NAME = 'offscreen_db_test';
export const RUNTIME_POOL_MAX = 4;
export const RUNTIME_QUEUE_LIMIT = 8;
export const RUNTIME_RELATIONS = Object.freeze([
  ...CANONICAL_D06_RELATIONS,
  'outbox',
  ...FIXTURE_RELATIONS,
]);
export const RUNTIME_TABLE_PRIVILEGES = Object.freeze([
  'SELECT',
  'INSERT',
  'UPDATE',
]);
const FORBIDDEN_TABLE_PRIVILEGES = Object.freeze([
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
]);
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const SYSTEM_SCHEMAS = `('pg_catalog','information_schema','pg_toast')`;

const refuse = (code) => {
  throw new TargetRefusal(code);
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const quoteIdent = (name) => {
  if (typeof name !== 'string' || !IDENT.test(name))
    refuse('db-identifier-invalid');
  return `"${name}"`;
};
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** The only mutating statements issued after the migration: exact, fixed, identifiers validated. */
export function buildGrantStatements(runtimeRole) {
  const r = quoteIdent(runtimeRole);
  return [
    `GRANT CONNECT ON DATABASE ${quoteIdent(DATABASE_NAME)} TO ${r}`,
    `GRANT USAGE ON SCHEMA public TO ${r}`,
    ...RUNTIME_RELATIONS.map(
      (t) =>
        `GRANT ${RUNTIME_TABLE_PRIVILEGES.join(', ')} ON TABLE public.${quoteIdent(t)} TO ${r}`,
    ),
  ];
}

/** Managed pool configuration the later runtime composition must use (max 4, queue 8). Never journaled. */
export function runtimeDatabaseConfig(manifest, fs = nodeFs) {
  const url = readProtectedUrl(fs, manifest.postgres.runtimeUrlFile);
  return {
    connectionString: url,
    max: RUNTIME_POOL_MAX,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    idle_in_transaction_session_timeout: 10000,
    idleTimeoutMillis: 10000,
    managed: { queueLimit: RUNTIME_QUEUE_LIMIT, acquireTimeoutMs: 5000 },
  };
}

function readProtectedUrl(fs, file) {
  return String(fs.readFileSync(file, 'utf8')).trim();
}

const q = async (client, text, params) => {
  const r = await client.query(text, params);
  return r.rows ?? [];
};

const IDENTITY_SQL = `SELECT current_database() AS database, current_user AS "user",
  (SELECT oid::int FROM pg_database WHERE datname = current_database()) AS database_oid,
  (SELECT oid::int FROM pg_roles WHERE rolname = current_user) AS role_oid,
  (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
  current_setting('server_version_num')::int AS server_version,
  host(inet_server_addr()) AS host, inet_server_port() AS port,
  (SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database()) AS encoding,
  (SELECT datdba::int FROM pg_database WHERE datname = current_database()) AS database_owner_oid`;
const ROLES_SQL = `SELECT rolname AS name, oid::int AS oid, rolsuper, rolcreaterole, rolcreatedb,
  rolbypassrls, rolreplication FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname`;
const MEMBERSHIP_SQL = `SELECT count(*)::int AS n FROM pg_auth_members WHERE member = $1::oid`;
const REVERSE_MEMBERSHIP_SQL = `SELECT pg_has_role($1::oid, $2::oid, 'USAGE') OR pg_has_role($1::oid, $2::oid, 'MEMBER') AS member`;
const FRESH_SQL = `SELECT
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname NOT IN ${SYSTEM_SCHEMAS} AND c.relkind IN ('r','p','v','m','f','S','c')) AS relations,
  (SELECT count(*)::int FROM pg_namespace WHERE nspname NOT IN ${SYSTEM_SCHEMAS} AND nspname NOT LIKE 'pg\\_%' AND nspname <> 'public') AS extra_schemas`;
const BORROWERS_SQL = `SELECT count(*)::int AS n FROM pg_stat_activity
  WHERE datid = (SELECT oid FROM pg_database WHERE datname = current_database()) AND pid <> pg_backend_pid()`;
const DB_SCHEMA_PRIV_SQL = `SELECT
  has_database_privilege($1::oid, current_database(), 'CONNECT') AS connect,
  has_database_privilege($1::oid, current_database(), 'CREATE') AS db_create,
  has_database_privilege($1::oid, current_database(), 'TEMP') AS db_temp,
  has_schema_privilege($1::oid, 'public', 'USAGE') AS public_usage,
  has_schema_privilege($1::oid, 'public', 'CREATE') AS public_create,
  (SELECT count(*)::int FROM pg_namespace
     WHERE nspname <> 'public' AND (
       has_schema_privilege($1::oid, oid, 'CREATE')
       OR (nspname NOT IN ${SYSTEM_SCHEMAS} AND has_schema_privilege($1::oid, oid, 'USAGE')))) AS other_schema_count`;
const TABLE_PRIV_SQL = `SELECT n.nspname AS schema, c.relname AS name, c.relowner::int AS owner_oid,
  has_table_privilege($1::oid, c.oid, 'SELECT') AS "select",
  has_table_privilege($1::oid, c.oid, 'INSERT') AS "insert",
  has_table_privilege($1::oid, c.oid, 'UPDATE') AS "update",
  has_table_privilege($1::oid, c.oid, 'DELETE') AS "delete",
  has_table_privilege($1::oid, c.oid, 'TRUNCATE') AS "truncate",
  has_table_privilege($1::oid, c.oid, 'REFERENCES') AS "references",
  has_table_privilege($1::oid, c.oid, 'TRIGGER') AS "trigger",
  has_table_privilege($1::oid, c.oid, 'MAINTAIN') AS "maintain",
  has_table_privilege($1::oid, c.oid, 'SELECT WITH GRANT OPTION,INSERT WITH GRANT OPTION,UPDATE WITH GRANT OPTION,DELETE WITH GRANT OPTION,TRUNCATE WITH GRANT OPTION,REFERENCES WITH GRANT OPTION,TRIGGER WITH GRANT OPTION') AS grant_option
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname NOT IN ${SYSTEM_SCHEMAS} AND c.relkind IN ('r','p','v','m','f')
  ORDER BY n.nspname, c.relname`;
const OWNED_BY_RUNTIME_SQL = `SELECT count(*)::int AS n FROM pg_class WHERE relowner = $1::oid`;

function checkIdentity(id, pg) {
  const got = {
    database: id?.database,
    user: id?.user,
    databaseOid: id?.database_oid,
    roleOid: id?.role_oid,
    systemIdentifier: id?.system_identifier,
    serverVersion: id?.server_version,
    host: id?.host,
    port: id?.port,
    encoding: id?.encoding,
  };
  const want = {
    database: DATABASE_NAME,
    user: pg.migrationRole,
    databaseOid: pg.databaseOid,
    roleOid: pg.migrationRoleOid,
    systemIdentifier: pg.systemIdentifier,
    serverVersion: pg.serverVersion,
    host: pg.host,
    port: pg.port,
    encoding: 'UTF8',
  };
  if (!eq(got, want)) refuse('db-session-identity-mismatch');
  if (id.database_owner_oid !== pg.migrationRoleOid)
    refuse('db-owner-not-migration-role');
}

async function checkRoles(client, pg) {
  const rows = await q(client, ROLES_SQL, [
    [pg.migrationRole, pg.runtimeRole].sort(),
  ]);
  const byName = new Map(rows.map((r) => [r.name, r]));
  const mig = byName.get(pg.migrationRole);
  const run = byName.get(pg.runtimeRole);
  if (
    !mig ||
    !run ||
    mig.oid !== pg.migrationRoleOid ||
    run.oid !== pg.runtimeRoleOid
  )
    refuse('db-role-identity-mismatch');
  for (const f of [
    'rolsuper',
    'rolcreaterole',
    'rolcreatedb',
    'rolbypassrls',
    'rolreplication',
  ])
    if (run[f] !== false) refuse('db-runtime-role-privileged');
  const [{ n }] = await q(client, MEMBERSHIP_SQL, [pg.runtimeRoleOid]);
  if (n !== 0) refuse('db-runtime-role-membership');
  const [{ member }] = await q(client, REVERSE_MEMBERSHIP_SQL, [
    pg.runtimeRoleOid,
    pg.migrationRoleOid,
  ]);
  if (member !== false) refuse('db-runtime-role-membership');
  const [{ n: owned }] = await q(client, OWNED_BY_RUNTIME_SQL, [
    pg.runtimeRoleOid,
  ]);
  if (owned !== 0) refuse('db-runtime-role-owns-objects');
}

/** Effective, inherited and PUBLIC-aware proof that the runtime role holds exactly the fixed predicate. */
export async function verifyRuntimePrivileges(client, pg, { expectGranted }) {
  const [p] = await q(client, DB_SCHEMA_PRIV_SQL, [pg.runtimeRoleOid]);
  if (!p) refuse('db-privilege-unreadable');
  // count(*)::int arrives as a JavaScript number from node-pg; anything else is an unreadable result, never zero.
  if (!Number.isSafeInteger(p.other_schema_count) || p.other_schema_count < 0)
    refuse('db-privilege-unreadable');
  if (p.db_create !== false || p.db_temp !== false || p.public_create !== false)
    refuse('db-runtime-excess-privilege');
  if (p.other_schema_count !== 0) refuse('db-runtime-excess-privilege');
  if (p.connect !== expectGranted || p.public_usage !== expectGranted)
    refuse(expectGranted ? 'db-grant-missing' : 'db-runtime-preexisting-grant');
  const tables = await q(client, TABLE_PRIV_SQL, [pg.runtimeRoleOid]);
  const wanted = new Set(RUNTIME_RELATIONS);
  const seen = new Set();
  for (const t of tables) {
    const mine = t.schema === 'public' && wanted.has(t.name);
    if (mine) {
      seen.add(t.name);
      if (t.owner_oid !== pg.migrationRoleOid) refuse('db-relation-owner');
    }
    const allowed = mine && expectGranted;
    for (const k of RUNTIME_TABLE_PRIVILEGES) {
      if (t[k.toLowerCase()] !== allowed)
        refuse(allowed ? 'db-grant-missing' : 'db-runtime-excess-privilege');
    }
    for (const k of FORBIDDEN_TABLE_PRIVILEGES)
      if (t[k.toLowerCase()] !== false) refuse('db-runtime-excess-privilege');
    if (t.grant_option !== false) refuse('db-runtime-excess-privilege');
  }
  if (expectGranted && seen.size !== wanted.size) refuse('db-grant-missing');
  const [{ n: owned }] = await q(client, OWNED_BY_RUNTIME_SQL, [
    pg.runtimeRoleOid,
  ]);
  if (owned !== 0) refuse('db-runtime-role-owns-objects');
}

/**
 * Read-only preflight over the migration session. Refuses a wrong identity/role, privileged or member runtime role,
 * non-fresh (possibly partial) database, any other borrower and any pre-existing runtime privilege incl. PUBLIC.
 */
export async function preflightDatabase(client, pg) {
  const [id] = await q(client, IDENTITY_SQL);
  checkIdentity(id, pg);
  await checkRoles(client, pg);
  const [fresh] = await q(client, FRESH_SQL);
  if (!fresh || fresh.relations !== 0 || fresh.extra_schemas !== 0)
    refuse('db-not-fresh');
  const [{ n }] = await q(client, BORROWERS_SQL);
  if (n !== 0) refuse('db-other-borrowers');
  await verifyRuntimePrivileges(client, pg, { expectGranted: false });
  return { encoding: id.encoding };
}

/**
 * Guarded setup. `admission` is the frozen result of admitTarget. deps: makeClient(role) -> {query,end} (only the
 * migration role is ever requested), applyMigrations(config, folder), migrationsFolder, fs, readFixtureSql.
 */
export async function installDatabase({ admission, deps }) {
  const m = admission.manifest;
  const pg = m.postgres;
  if (
    m.authorization?.exclusiveDb !== true ||
    m.authorization?.installSchemaAndGrants !== true
  )
    refuse('missing-db-authorization');
  const fs = deps.fs ?? nodeFs;
  const journal = admission.journal;
  admission.recheckLease();

  const client = await deps.makeClient('migration');
  try {
    const preflightId = journal.intent('db-preflight', {});
    try {
      await preflightDatabase(client, pg);
    } catch (error) {
      // Fixed reason only: never the driver message, SQL, parameters or credentials. A journal failure here
      // must not mask the original refusal; the journal latches and the caller still settles and marks the lease.
      const reason =
        error instanceof TargetRefusal &&
        PREFLIGHT_REFUSAL_CODES.includes(error.code)
          ? error.code
          : PREFLIGHT_GENERIC_FAILURE;
      try {
        journal.outcome(preflightId, 'db-preflight', { ok: false, reason });
      } catch {
        /* original failure wins */
      }
      throw error;
    }
    journal.outcome(preflightId, 'db-preflight', { ok: true });
    admission.recheckLease();

    const migrationConfig = {
      connectionString: readProtectedUrl(fs, pg.migrationUrlFile),
      max: 1,
      connectionTimeoutMillis: 5000,
      statement_timeout: 120000,
      idle_in_transaction_session_timeout: 10000,
      idleTimeoutMillis: 10000,
    };
    const step = async (kind, fields, fn) => {
      // Optional budget gate: a stage that has not started when the suite budget is gone is never started.
      await deps.beforeStage?.(kind);
      const id = journal.intent(kind, fields);
      try {
        await fn();
      } catch (error) {
        journal.outcome(id, kind, { ok: false, name: String(error?.name) });
        throw error;
      }
      journal.outcome(id, kind, { ok: true });
    };

    await step('db-migrate', { folder: 'packages/foundation/db/migrations' }, () =>
      deps.applyMigrations(migrationConfig, deps.migrationsFolder),
    );
    admission.recheckLease();

    const fixtureSql = (deps.readFixtureSql ?? readFixtureSchemaSql)();
    await step(
      'db-fixture-ddl',
      { fixtureSha: sha256(fixtureSql) },
      async () => {
        await client.query('BEGIN');
        try {
          await client.query(fixtureSql);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      },
    );
    admission.recheckLease();

    const grants = buildGrantStatements(pg.runtimeRole);
    await step('db-grants', { statements: grants.length }, async () => {
      await client.query('BEGIN');
      try {
        for (const s of grants) await client.query(s);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    });

    await step(
      'db-verify',
      { relations: RUNTIME_RELATIONS.length },
      async () => {
        await verifyRuntimePrivileges(client, pg, { expectGranted: true });
      },
    );
  } finally {
    await client.end();
  }
  return Object.freeze({
    runtimeConfig: () => runtimeDatabaseConfig(m, fs),
  });
}
