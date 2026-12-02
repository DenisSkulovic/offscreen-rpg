// D04-E1-16.T01 native target guard (test-harness only; NOT RUN against a database).
// Source: CONSTRUCTION.md section 6. Accepts only an explicit owner-owned protected manifest;
// no DATABASE_URL, no process environment, no driver import. The caller injects the pg client factory.
// Every statement issued here is a read-only SELECT; the guard never creates/drops a database or role.
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';

export const MANIFEST_VERSION = 'd04.pg-proof.v1';
export const GROUPS = Object.freeze(['admission', 'publication', 'custody']);
export const LEASE_KEY = 1144009729; // fixed exclusive-session advisory key (CONSTRUCTION section 6)
export const AUTHORIZATION = 'fresh-isolated-disposable-pg-fixed-migrations-fixture-only';
const MAX_MANIFEST_BYTES = 16 * 1024;
const FIELDS = [
  'version', 'sourceSha', 'buildHash', 'group', 'nonce', 'dbName', 'url',
  'role', 'systemIdentifier', 'dbOid', 'authorization',
];

const MESSAGES = {
  'wrong-target': 'native target identity does not match the manifest',
  'wrong-role': 'native target role is not the exact safe owning role',
  'wrong-group': 'native target group does not match the request',
  'bad-manifest': 'native target manifest is invalid or unsafe',
  'shared-database': 'native target is shared, used or leased by another session',
  'lease-lost': 'native target exclusive lease is not held',
  'missing-authority': 'native target authority is missing',
};

export class TargetGuardError extends Error {
  constructor(code, detail) {
    super(detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code]);
    this.name = 'TargetGuardError';
    this.code = code;
  }
}

const credentials = new WeakMap(); // manifest -> connection parts incl. password (never enumerable)

function bad(detail) {
  return new TargetGuardError('bad-manifest', detail);
}

export function loadManifest(path) {
  if (typeof path !== 'string' || path === '') throw new TargetGuardError('missing-authority', 'manifest path');
  if (!path.startsWith('/')) throw bad('path must be absolute');
  let fd;
  let text;
  try {
    const link = lstatSync(path);
    if (link.isSymbolicLink()) throw bad('symlink');
    if (!link.isFile()) throw bad('not a regular file');
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const st = fstatSync(fd);
    if (!st.isFile()) throw bad('not a regular file');
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw bad('not owned by current user');
    if ((st.mode & 0o777) !== 0o600) throw bad('mode must be 0600');
    if (st.size > MAX_MANIFEST_BYTES) throw bad('oversized');
    text = readFileSync(fd, 'utf8');
  } catch (error) {
    if (error instanceof TargetGuardError) throw error;
    throw bad('unreadable');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw bad('not strict JSON');
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw bad('not an object');
  const keys = Object.keys(raw);
  if (keys.length !== FIELDS.length || !FIELDS.every((k) => Object.hasOwn(raw, k))) throw bad('field set');
  for (const k of FIELDS) if (typeof raw[k] !== 'string') throw bad('field type');
  if (raw.version !== MANIFEST_VERSION) throw bad('version');
  if (!/^[0-9a-f]{40}$/.test(raw.sourceSha)) throw bad('sourceSha');
  if (!/^[0-9a-f]{64}$/.test(raw.buildHash)) throw bad('buildHash');
  if (!GROUPS.includes(raw.group)) throw bad('group');
  if (!/^[0-9a-f]{32}$/.test(raw.nonce)) throw bad('nonce');
  if (raw.dbName !== `offscreen_d04_${raw.nonce}`) throw bad('dbName');
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(raw.role)) throw bad('role');
  if (!/^[0-9]{1,20}$/.test(raw.systemIdentifier)) throw bad('systemIdentifier');
  if (!/^[0-9]{1,10}$/.test(raw.dbOid)) throw bad('dbOid');
  if (raw.authorization !== AUTHORIZATION) throw new TargetGuardError('missing-authority', 'operator authorization');
  let url;
  try {
    url = new URL(raw.url);
  } catch {
    throw bad('url');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') throw bad('url scheme');
  if (url.hostname !== '127.0.0.1') throw bad('url host must be 127.0.0.1');
  if (!/^[0-9]{2,5}$/.test(url.port) || Number(url.port) < 1024 || Number(url.port) > 65535) throw bad('url port');
  if (url.search !== '' || url.hash !== '') throw bad('url options');
  if (url.pathname !== `/${raw.dbName}`) throw bad('url database');
  if (decodeURIComponent(url.username) !== raw.role) throw bad('url role');
  const manifest = Object.freeze({
    version: raw.version, sourceSha: raw.sourceSha, buildHash: raw.buildHash, group: raw.group,
    nonce: raw.nonce, dbName: raw.dbName, role: raw.role, host: url.hostname, port: Number(url.port),
    systemIdentifier: raw.systemIdentifier, dbOid: raw.dbOid,
  });
  credentials.set(manifest, Object.freeze({
    host: url.hostname, port: Number(url.port), user: raw.role, database: raw.dbName,
    password: decodeURIComponent(url.password),
  }));
  return manifest;
}

// Pure comparator. actual: { database, user, sessionUser?, oid, systemIdentifier, encoding, serverAddr?, group? }
export function assertTargetIdentity(manifest, actual) {
  if (!manifest || !actual) throw new TargetGuardError('missing-authority', 'identity');
  if (actual.group !== undefined && actual.group !== manifest.group) throw new TargetGuardError('wrong-group');
  if (actual.user !== manifest.role || (actual.sessionUser !== undefined && actual.sessionUser !== manifest.role)) {
    throw new TargetGuardError('wrong-role', 'user');
  }
  if (actual.database !== manifest.dbName) throw new TargetGuardError('wrong-target', 'database');
  if (String(actual.oid) !== manifest.dbOid) throw new TargetGuardError('wrong-target', 'oid');
  if (String(actual.systemIdentifier) !== manifest.systemIdentifier) throw new TargetGuardError('wrong-target', 'system');
  if (actual.encoding !== 'UTF8') throw new TargetGuardError('wrong-target', 'encoding');
  if (actual.serverAddr !== undefined && actual.serverAddr !== null
    && !['127.0.0.1', '::1'].includes(String(actual.serverAddr).replace(/\/\d+$/, ''))) {
    throw new TargetGuardError('wrong-target', 'not loopback');
  }
}

export function assertSafeRole(role) {
  if (!role) throw new TargetGuardError('wrong-role', 'role not visible');
  for (const attr of ['rolsuper', 'rolcreatedb', 'rolcreaterole', 'rolreplication', 'rolbypassrls']) {
    if (role[attr] !== false) throw new TargetGuardError('wrong-role', 'unsafe attribute');
  }
}

async function read(client, text, values) {
  if (!/^\s*select\b/i.test(text)) throw new TargetGuardError('wrong-target', 'guard is read-only');
  const result = await client.query(text, values);
  return result.rows;
}

const consumed = new Set();

export async function openGuardedTarget(manifest, options = {}) {
  const parts = manifest && credentials.get(manifest);
  if (!parts) throw new TargetGuardError('missing-authority', 'manifest');
  const { connect, group } = options;
  if (typeof connect !== 'function') throw new TargetGuardError('missing-authority', 'connect');
  if (group !== manifest.group) throw new TargetGuardError('wrong-group');
  const consumedKey = `${manifest.group}:${manifest.nonce}`;
  if (consumed.has(consumedKey)) throw new TargetGuardError('shared-database', 'consumed');

  let client;
  try {
    client = await connect({ ...parts, application_name: 'd04-native-guard' });
  } catch {
    throw new TargetGuardError('wrong-target', 'connect failed');
  }
  const refuse = async (error) => {
    try { await client.end(); } catch { /* owned connection only */ }
    throw error instanceof TargetGuardError ? error : new TargetGuardError('wrong-target', 'preflight failed');
  };
  try {
    const [id] = await read(client,
      'SELECT current_database() AS database, current_user AS "user", session_user AS "sessionUser", '
      + '(SELECT oid::text FROM pg_database WHERE datname = current_database()) AS oid, '
      + '(SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier", '
      + "current_setting('server_encoding') AS encoding, inet_server_addr()::text AS \"serverAddr\"");
    assertTargetIdentity(manifest, { ...id, group });
    const roles = await read(client,
      'SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles WHERE rolname = current_user');
    assertSafeRole(roles[0]);
    const [lock] = await read(client, 'SELECT pg_try_advisory_lock($1::bigint) AS acquired', [LEASE_KEY]);
    if (!lock || lock.acquired !== true) throw new TargetGuardError('shared-database', 'lease not acquired');
    const [others] = await read(client,
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()');
    if (!others || others.n !== 0) throw new TargetGuardError('shared-database', 'other sessions');
    const [used] = await read(client,
      'SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace '
      + "WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' "
      + "AND c.relkind IN ('r','p','v','m','S','f')");
    const [schemas] = await read(client,
      "SELECT count(*)::int AS n FROM pg_namespace WHERE nspname IN ('drizzle')");
    if (!used || used.n !== 0 || !schemas || schemas.n !== 0) {
      throw new TargetGuardError('shared-database', 'not fresh');
    }
  } catch (error) {
    return refuse(error);
  }
  consumed.add(consumedKey);
  let released = false;
  const lease = Object.freeze({ key: LEASE_KEY, group: manifest.group, nonce: manifest.nonce });
  return Object.freeze({
    client,
    lease,
    async release() {
      if (released) return;
      released = true;
      await client.end(); // owned connection only; closing it drops the session lease
    },
  });
}

export async function leaseStillHeld(client) {
  let rows;
  try {
    rows = await read(client,
      'SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = $1 AND pid = pg_backend_pid() AND granted '
      + 'AND classid = 0 AND objid = $2::oid AND objsubid = 1) AS held', ['advisory', LEASE_KEY]);
  } catch {
    throw new TargetGuardError('lease-lost');
  }
  if (!rows[0] || rows[0].held !== true) throw new TargetGuardError('lease-lost');
  return true;
}
