/**
 * D08 E1-12 T02 | native test-only session and fault helper (NATIVE-PLANNING P2b/P2d).
 *
 * Standalone ESM executed only by the fixed native bootstrap inside the exact API Pod. No
 * import-time effects. Exactly one checked-out database client, opened and identity-proved
 * with fixed SELECTs before the host gate; every later query uses that client. No arbitrary
 * SQL, URL, PID, path, login or credential comes from the request. Static codes only; no
 * error text, cookie or token is ever written to a frame except private seed cookies.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import { drizzle } from 'drizzle-orm/node-postgres';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { authOptions } from '@offscreen/api/auth';
import { readAuthConfig } from '@offscreen/api/auth-config';

const OPENED_TO_PROCEED_MS = 15_000;
const FAULT_LOCK_WATCHDOG_MS = 10_000;
const MAX_FAULT_COMMANDS = 5;
const EXPIRED_AT = '2000-01-01 00:00:00';
const HTTP_TIMEOUT_MS = 10_000;
const HTTP_TEXT_CAP = 4096;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA40 = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SLOT = /^dev-[1-9][0-9]*$/;
const OPAQUE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const NAMESPACE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const OPS = [
  'preflight',
  'seed',
  'verify',
  'expire',
  'revoke',
  'cleanup',
  'fault',
  'http',
] as const;
type Op = (typeof OPS)[number];
const D08_ENV = [
  'OFFSCREEN_D08_API_FIXTURE',
  'OFFSCREEN_D08_WEB_FIXTURE',
  'OFFSCREEN_D08_API_NAMESPACE',
  'OFFSCREEN_D08_API_GAME_PORT',
  'OFFSCREEN_DEV_D08_LAUNCH_ID',
] as const;
const HTTP_ROUTES = {
  alpha: '/api/application/v1/fixtures/alpha',
  beta: '/api/application/v1/fixtures/beta',
  compute: '/api/application/v1/fixtures/compute',
  me: '/api/web/v1/me',
} as const;
const REQUEST_KEYS = [
  'version',
  'op',
  'operationId',
  'runId',
  'sourceSha',
  'slot',
  'mode',
  'verifyMode',
  'namespace',
  'namespaceUid',
  'gamePort',
  'sessionKey',
  'users',
  'sessions',
  'http',
];
const SESSION_OWNER = { A1: 'A', A2: 'A', B1: 'B' } as const;
type SessionKey = keyof typeof SESSION_OWNER;
const SESSION_KEYS = Object.keys(SESSION_OWNER) as SessionKey[];

/** Fixed inbound user.id references; only session/account may hold fixture rows. */
const USER_REFS: readonly (readonly [string, string])[] = [
  ['session', 'user_id'],
  ['account', 'user_id'],
  ['storyteller_preset', 'owner_id'],
  ['story_draft', 'owner_id'],
  ['generation', 'owner_id'],
  ['qa_run', 'owner_id'],
  ['story', 'owner_id'],
  ['admin_staff_principal', 'auth_user_id'],
  ['story_viewer_visit', 'viewer_id'],
  ['story_viewer_visit_open', 'viewer_id'],
  ['story_viewer_visit_ack', 'viewer_id'],
  ['custom_intent_candidate', 'owner_id'],
  ['custom_intent_candidate', 'viewer_id'],
  ['story_delegation_policy', 'owner_id'],
  ['campaign_delegated_offer', 'owner_id'],
  ['storyteller_current_owner_grant', 'user_id'],
  ['story_launch', 'owner_id'],
  ['terminal_device_pairing', 'owner_id'],
  ['terminal_access_token', 'user_id'],
];
const SESSION_REFS: readonly (readonly [string, string])[] = [
  ['admin_staff_session', 'auth_session_id'],
];
const FIXTURE_USER_REFS = new Set(['session.user_id', 'account.user_id']);

type Row = Record<string, unknown>;
type Frame = Record<string, unknown>;
export type FixtureIO = {
  /** Next NDJSON line, or null at EOF. */
  read(): Promise<string | null>;
  write(frame: Frame): void;
};
type Identity = { id: string; email: string; name: string };
type SessionRef = { id: string; userId: string; state: string };
type Request = {
  op: Op;
  operationId: string;
  runId: string;
  slot: string;
  mode: 'ordinary-disabled' | 'selected-enabled';
  verifyMode: 'sessions' | 'clean' | null;
  namespace: string;
  gamePort: number;
  sessionKey: SessionKey | null;
  users: { A: Identity; B: Identity } | null;
  sessions: Record<SessionKey, SessionRef> | null;
  http: HttpRequest | null;
};
type HttpRequest = {
  route: keyof typeof HTTP_ROUTES;
  method: 'GET' | 'POST';
  cookie: string | null;
  tag: string | null;
  origin: string | null | undefined;
  body: string | null;
  unmarked: boolean;
};

class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
const refuse = (code: string): never => {
  throw new Refusal(code);
};
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const exactKeys = (o: Record<string, unknown>, keys: readonly string[]) => {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => k.includes(x));
};
const str = (r: Row | undefined, k: string): string => {
  const v = r?.[k];
  return typeof v === 'string' ? v : refuse('row-shape');
};
const num = (r: Row | undefined, k: string): number => {
  const v = r?.[k];
  return typeof v === 'number' ? v : refuse('row-shape');
};

/** Derived reserved identities; must equal the host's `nativeEmails`. */
function emails(runId: string) {
  return {
    A: { email: `d08-${runId}-a@example.invalid`, name: `D08 ${runId} A` },
    B: { email: `d08-${runId}-b@example.invalid`, name: `D08 ${runId} B` },
  };
}

function parseIdentity(v: unknown, expected: { email: string; name: string }) {
  if (
    !isObj(v) ||
    !exactKeys(v, ['id', 'email', 'name']) ||
    typeof v['id'] !== 'string' ||
    !OPAQUE_ID.test(v['id']) ||
    v['email'] !== expected.email ||
    v['name'] !== expected.name
  )
    return refuse('request-identity');
  return { id: v['id'], email: expected.email, name: expected.name };
}

function parseHttp(v: unknown): HttpRequest {
  if (!isObj(v)) return refuse('request-http');
  const allowed = [
    'route',
    'method',
    'cookie',
    'tag',
    'origin',
    'body',
    'unmarked',
  ];
  if (!Object.keys(v).every((k) => allowed.includes(k)))
    return refuse('request-http');
  const route = v['route'];
  if (typeof route !== 'string' || !Object.hasOwn(HTTP_ROUTES, route))
    return refuse('request-http');
  const method = v['method'];
  if (method !== 'GET' && method !== 'POST') return refuse('request-http');
  const header = (x: unknown, max: number): string | null => {
    if (x === undefined || x === null) return null;
    if (typeof x !== 'string' || x.length > max || !/^[\x21-\x7e ]+$/.test(x))
      return refuse('request-http');
    return x;
  };
  const originRaw = v['origin'];
  let origin: string | null | undefined;
  if (originRaw === undefined) origin = undefined;
  else if (originRaw === null) origin = null;
  else if (
    typeof originRaw === 'string' &&
    /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(originRaw)
  )
    origin = originRaw;
  else return refuse('request-http');
  const body = v['body'];
  if (
    body !== undefined &&
    body !== null &&
    (typeof body !== 'string' || body.length > 1024)
  )
    return refuse('request-http');
  if (v['unmarked'] !== undefined && typeof v['unmarked'] !== 'boolean')
    return refuse('request-http');
  return {
    route: route as keyof typeof HTTP_ROUTES,
    method,
    cookie: header(v['cookie'], 2048),
    tag: header(v['tag'], 256),
    origin,
    body: typeof body === 'string' ? body : null,
    unmarked: v['unmarked'] === true,
  };
}

function parseRequest(raw: unknown): Request {
  if (!isObj(raw) || !exactKeys(raw, REQUEST_KEYS) || raw['version'] !== 1)
    return refuse('request-keys');
  const op = raw['op'];
  if (typeof op !== 'string' || !(OPS as readonly string[]).includes(op))
    return refuse('request-op');
  const operationId = raw['operationId'];
  const runId = raw['runId'];
  const slot = raw['slot'];
  const namespace = raw['namespace'];
  const gamePort = raw['gamePort'];
  if (
    typeof operationId !== 'string' ||
    !UUID.test(operationId) ||
    typeof runId !== 'string' ||
    !UUID.test(runId) ||
    typeof raw['sourceSha'] !== 'string' ||
    !SHA40.test(raw['sourceSha']) ||
    typeof slot !== 'string' ||
    !SLOT.test(slot) ||
    (raw['mode'] !== 'ordinary-disabled' &&
      raw['mode'] !== 'selected-enabled') ||
    typeof namespace !== 'string' ||
    !NAMESPACE.test(namespace) ||
    typeof raw['namespaceUid'] !== 'string' ||
    !UUID.test(raw['namespaceUid']) ||
    typeof gamePort !== 'number' ||
    !Number.isSafeInteger(gamePort) ||
    gamePort < 1 ||
    gamePort > 65535
  )
    return refuse('request-scope');
  const verifyMode = raw['verifyMode'];
  if (
    op === 'verify'
      ? verifyMode !== 'sessions' && verifyMode !== 'clean'
      : verifyMode !== null
  )
    return refuse('request-verify-mode');
  const sessionKey = raw['sessionKey'];
  if (sessionKey !== (op === 'expire' ? 'A1' : op === 'revoke' ? 'B1' : null))
    return refuse('request-session-key');
  const em = emails(runId);
  let users: Request['users'] = null;
  let sessions: Request['sessions'] = null;
  const needsIdentity = !['preflight', 'seed', 'http'].includes(op);
  if (needsIdentity) {
    const u = raw['users'];
    const s = raw['sessions'];
    if (
      !isObj(u) ||
      !exactKeys(u, ['A', 'B']) ||
      !isObj(s) ||
      !exactKeys(s, SESSION_KEYS)
    )
      return refuse('request-identity');
    users = { A: parseIdentity(u['A'], em.A), B: parseIdentity(u['B'], em.B) };
    if (users.A.id === users.B.id) return refuse('request-identity');
    const out = {} as Record<SessionKey, SessionRef>;
    const ids = new Set<string>();
    for (const k of SESSION_KEYS) {
      const e = s[k];
      if (
        !isObj(e) ||
        typeof e['id'] !== 'string' ||
        !OPAQUE_ID.test(e['id']) ||
        e['userId'] !== users[SESSION_OWNER[k]].id ||
        typeof e['state'] !== 'string' ||
        !['valid', 'expired', 'revoked'].includes(e['state'])
      )
        return refuse('request-identity');
      ids.add(e['id']);
      out[k] = { id: e['id'], userId: e['userId'], state: e['state'] };
    }
    if (ids.size !== 3) return refuse('request-identity');
    sessions = out;
  } else if (
    op !== 'http' &&
    (raw['users'] !== null || raw['sessions'] !== null)
  ) {
    // Pre-seed operations carry no identity.
    if (op === 'preflight' || op === 'seed') return refuse('request-identity');
  }
  if (op === 'http' ? raw['http'] === null : raw['http'] !== null)
    return refuse('request-http');
  return {
    op: op as Op,
    operationId,
    runId,
    slot,
    mode: raw['mode'],
    verifyMode: verifyMode as Request['verifyMode'],
    namespace,
    gamePort,
    sessionKey: sessionKey as SessionKey | null,
    users,
    sessions,
    http: op === 'http' ? parseHttp(raw['http']) : null,
  };
}

/* ------------------------------------------------------------------ http -- */

type Deps = {
  fetch: typeof fetch;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  /** Yields the real Database-shaped connect/close owner. */
  openDatabase: () => { database: Database; db: string; role: string };
  /** Environment/DB binding gate. */
  bind: (req: Request) => void;
};

const boundedHeader = (v: string | null): string | null => {
  if (v !== null && Buffer.byteLength(v) > 256) return refuse('http-header');
  return v;
};

async function runHttp(
  req: Request,
  doFetch: typeof fetch = fetch,
): Promise<Frame> {
  const h = req.http ?? refuse('request-http');
  const headers: Record<string, string> = {
    connection: 'close',
    'cache-control': 'no-store',
  };
  if (!h.unmarked) headers['x-offscreen-web-protocol'] = '1';
  if (h.cookie !== null) headers['cookie'] = h.cookie;
  if (h.tag !== null) headers['x-offscreen-owner'] = h.tag;
  const origin =
    h.origin === undefined ? `http://127.0.0.1:${req.gamePort}` : h.origin;
  if (origin !== null) headers['origin'] = origin;
  if (h.body !== null) headers['content-type'] = 'application/json';
  const response = await doFetch(
    `http://game-api.${req.namespace}.svc.cluster.local:3001${HTTP_ROUTES[h.route]}`,
    {
      method: h.method,
      headers,
      ...(h.body !== null ? { body: h.body } : {}),
      redirect: 'manual',
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    },
  );
  const status = response.status;
  if (!Number.isInteger(status) || status < 100 || status > 599)
    return refuse('http-status');
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const next = await reader.read();
    if (next.done) break;
    if (total + next.value.byteLength > HTTP_TEXT_CAP) {
      await reader.cancel();
      return refuse('http-body-too-large');
    }
    total += next.value.byteLength;
    chunks.push(Buffer.from(next.value));
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      Buffer.concat(chunks),
    );
  } catch {
    return refuse('http-utf8');
  }
  if (text.startsWith('\uFEFF') || Buffer.byteLength(text) !== total)
    return refuse('http-utf8');
  const hs = response.headers;
  return {
    status,
    marker: boundedHeader(hs.get('x-offscreen-web-protocol')),
    tag: boundedHeader(hs.get('x-offscreen-owner')),
    contentType: boundedHeader(hs.get('content-type')),
    setCookieCount: hs.getSetCookie().length,
    hasLocation: hs.has('location'),
    hasETag: hs.has('etag'),
    hasLastModified: hs.has('last-modified'),
    redirected: response.redirected,
    bytes: total,
    text,
  };
}

/** Test-only seam for the compiled direct Service producer (no package export route). */
export const runHttpForTest = runHttp;

/* -------------------------------------------------------------------- db -- */

function connectOnce(database: Database) {
  return database.db.$client.connect();
}
type Client = Awaited<ReturnType<typeof connectOnce>>;

const sql = async (
  c: Client,
  text: string,
  values?: unknown[],
): Promise<{ rows: Row[]; rowCount: number }> => {
  const r = await c.query(text, values);
  return { rows: r.rows as Row[], rowCount: r.rowCount ?? 0 };
};

/** Read-only identity proof on the one admitted client; returns the opened tuple. */
async function proveIdentity(
  c: Client,
  expectedDb: string,
  expectedRole: string,
) {
  const id = await sql(
    c,
    `SELECT current_database() AS db, current_user AS usr, pg_backend_pid() AS pid,
            (SELECT (extract(epoch from backend_start)*1000000)::bigint::text
               FROM pg_stat_activity WHERE pid = pg_backend_pid()) AS start_us`,
  );
  const r = id.rows[0];
  if (
    id.rows.length !== 1 ||
    str(r, 'db') !== expectedDb ||
    str(r, 'usr') !== expectedRole
  )
    return refuse('db-identity');
  const schema = await sql(
    c,
    `SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('user','session','account')`,
  );
  if (num(schema.rows[0], 'n') !== 3) return refuse('db-schema');
  const pid = num(r, 'pid');
  const startUs = str(r, 'start_us');
  if (!/^[1-9][0-9]{0,24}$/.test(startUs)) return refuse('db-identity');
  return { pid, startUs };
}

async function absentByEmail(c: Client, runId: string) {
  const em = emails(runId);
  const r = await sql(
    c,
    `SELECT count(*)::int AS n FROM public."user" WHERE email = ANY($1::text[])`,
    [[em.A.email, em.B.email]],
  );
  return num(r.rows[0], 'n') === 0;
}

/** Guard fixed FK inventory and prove nonfixture dependencies are zero. */
async function dependencyCensus(
  c: Client,
  userIds: string[],
  sessionIds: string[],
) {
  const inv = await sql(
    c,
    `SELECT cr.relname AS tbl, a.attname AS col, cf.relname AS ref, af.attname AS refcol,
            array_length(k.conkey, 1) AS n
       FROM pg_constraint k
       JOIN pg_class cr ON cr.oid = k.conrelid
       JOIN pg_namespace nr ON nr.oid = cr.relnamespace
       JOIN pg_class cf ON cf.oid = k.confrelid
       JOIN pg_namespace nf ON nf.oid = cf.relnamespace
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
       JOIN pg_attribute af ON af.attrelid = k.confrelid AND af.attnum = k.confkey[1]
      WHERE k.contype = 'f' AND nf.nspname = 'public'
        AND cf.relname IN ('user', 'session')`,
  );
  const live: { tbl: string; col: string; ref: string }[] = [];
  for (const r of inv.rows) {
    const tbl = str(r, 'tbl');
    const col = str(r, 'col');
    const ref = str(r, 'ref');
    const known = (ref === 'user' ? USER_REFS : SESSION_REFS).some(
      ([t, cc]) => t === tbl && cc === col,
    );
    if (!known || num(r, 'n') !== 1 || str(r, 'refcol') !== 'id')
      return refuse('fk-unknown');
    live.push({ tbl, col, ref });
  }
  for (const { tbl, col, ref } of live) {
    if (ref === 'user' && FIXTURE_USER_REFS.has(`${tbl}.${col}`)) continue;
    // Identifiers come only from the fixed lists above (validated by the inventory match).
    const r = await sql(
      c,
      `SELECT count(*)::int AS n FROM public."${tbl}" WHERE "${col}" = ANY($1::text[])`,
      [ref === 'user' ? userIds : sessionIds],
    );
    if (num(r.rows[0], 'n') !== 0) return refuse('fk-dependency');
  }
}

async function userRowsExact(
  c: Client,
  users: { A: Identity; B: Identity },
  lock: boolean,
) {
  const r = await sql(
    c,
    `SELECT id, email, name FROM public."user" WHERE id = ANY($1::text[])${lock ? ' FOR UPDATE' : ''}`,
    [[users.A.id, users.B.id]],
  );
  if (r.rows.length !== 2) return refuse('user-census');
  for (const u of [users.A, users.B]) {
    const row = r.rows.find((x) => x['id'] === u.id);
    if (!row || str(row, 'email') !== u.email || str(row, 'name') !== u.name)
      return refuse('user-census');
  }
  const byEmail = await sql(
    c,
    `SELECT id FROM public."user" WHERE email = ANY($1::text[])`,
    [[users.A.email, users.B.email]],
  );
  if (
    byEmail.rows.length !== 2 ||
    !byEmail.rows.every((x) => x['id'] === users.A.id || x['id'] === users.B.id)
  )
    return refuse('user-census');
}

async function accountsZero(c: Client, userIds: string[]) {
  const r = await sql(
    c,
    `SELECT count(*)::int AS n FROM public."account" WHERE user_id = ANY($1::text[])`,
    [userIds],
  );
  if (num(r.rows[0], 'n') !== 0) return refuse('account-census');
}

async function begin(c: Client) {
  await sql(c, 'BEGIN');
  await sql(c, `SET LOCAL lock_timeout = '2000ms'`);
  await sql(c, `SET LOCAL statement_timeout = '5000ms'`);
}

async function runSeed(c: Client, req: Request) {
  const cfg = readAuthConfig(process.env);
  if (!(await absentByEmail(c, req.runId))) return refuse('seed-not-absent');
  // Local nonserved test-only view; authOptions only consumes `database.db`.
  const view = {
    db: drizzle(c) as unknown as Database['db'],
  } as unknown as Database;
  const utilities = testUtils();
  const strictUtilities = {
    ...utilities,
    init(context: Parameters<typeof utilities.init>[0]) {
      const result = utilities.init(context);
      return { ...result, options: result.options ?? {} };
    },
  };
  const auth = betterAuth({
    ...authOptions(view, cfg),
    plugins: [strictUtilities],
  });
  const helpers = (await auth.$context).test;
  const em = emails(req.runId);
  const users = {} as { A: Identity; B: Identity };
  for (const k of ['A', 'B'] as const) {
    const saved = await helpers.saveUser(
      helpers.createUser({ email: em[k].email, name: em[k].name }),
    );
    if (
      typeof saved.id !== 'string' ||
      !OPAQUE_ID.test(saved.id) ||
      saved.email !== em[k].email ||
      saved.name !== em[k].name
    )
      return refuse('seed-user');
    users[k] = { id: saved.id, email: saved.email, name: saved.name };
  }
  if (users.A.id === users.B.id) return refuse('seed-user');
  await userRowsExact(c, users, false);
  const sessions = {} as Record<SessionKey, Row>;
  const seen = new Set<string>();
  for (const k of SESSION_KEYS) {
    const owner = users[SESSION_OWNER[k]];
    const login = await helpers.login({ userId: owner.id });
    const cookie = login.headers.get('cookie');
    const token = login.token;
    if (typeof token !== 'string' || token.length === 0 || !cookie)
      return refuse('seed-login');
    // Signed cookie pair with the exact scoped prefix; token stays in memory.
    const pair = cookie
      .split(';')
      .map((p) => p.trim())
      .filter((p) => p.startsWith(`${req.slot}.session_token=`));
    const value = pair[0]?.slice(`${req.slot}.session_token=`.length) ?? '';
    if (pair.length !== 1 || decodeURIComponent(value).split('.')[0] !== token)
      return refuse('seed-cookie');
    const rows = await sql(
      c,
      `SELECT id, user_id, expires_at::text AS expires_at, created_at::text AS created_at,
              updated_at::text AS updated_at,
              (expires_at > (now() AT TIME ZONE 'UTC')) AS valid
         FROM public."session" WHERE token = $1`,
      [token],
    );
    const row = rows.rows[0];
    if (
      rows.rows.length !== 1 ||
      str(row, 'user_id') !== owner.id ||
      row?.['valid'] !== true ||
      seen.has(str(row, 'id'))
    )
      return refuse('seed-session');
    seen.add(str(row, 'id'));
    sessions[k] = {
      id: str(row, 'id'),
      userId: owner.id,
      state: 'valid',
      expiresAt: str(row, 'expires_at'),
      createdAt: str(row, 'created_at'),
      updatedAt: str(row, 'updated_at'),
      cookie: pair[0] ?? '',
    };
  }
  const userIds = [users.A.id, users.B.id];
  const sessionIds = SESSION_KEYS.map((k) => str(sessions[k], 'id'));
  const census = await sql(
    c,
    `SELECT id FROM public."session" WHERE user_id = ANY($1::text[])`,
    [userIds],
  );
  if (
    census.rows.length !== 3 ||
    !census.rows.every((r) => sessionIds.includes(str(r, 'id')))
  )
    return refuse('seed-census');
  await accountsZero(c, userIds);
  await dependencyCensus(c, userIds, sessionIds);
  return { users, sessions };
}

async function sessionRow(c: Client, id: string, lock = false) {
  const r = await sql(
    c,
    `SELECT id, user_id, expires_at::text AS expires_at, created_at::text AS created_at,
            updated_at::text AS updated_at,
            (expires_at > (now() AT TIME ZONE 'UTC')) AS valid
       FROM public."session" WHERE id = $1${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (r.rows.length === 0) return null;
  const only = r.rows[0];
  return r.rows.length === 1 && only !== undefined
    ? only
    : refuse('session-census');
}

async function sessionCensus(
  c: Client,
  users: { A: Identity; B: Identity },
  sessions: Record<SessionKey, SessionRef>,
  lock: boolean,
) {
  const r = await sql(
    c,
    `SELECT id, user_id FROM public."session" WHERE user_id = ANY($1::text[])${lock ? ' FOR UPDATE' : ''}`,
    [[users.A.id, users.B.id]],
  );
  const known = new Map(SESSION_KEYS.map((k) => [sessions[k].id, sessions[k]]));
  for (const row of r.rows) {
    const e = known.get(str(row, 'id'));
    if (!e || e.userId !== str(row, 'user_id')) return refuse('session-census');
  }
  return new Set(r.rows.map((x) => str(x, 'id')));
}

async function runVerify(c: Client, req: Request) {
  if (req.verifyMode === 'clean') {
    const users = req.users ?? refuse('request-identity');
    const sessions = req.sessions ?? refuse('request-identity');
    const userIds = [users.A.id, users.B.id];
    const r = await sql(
      c,
      `SELECT
         (SELECT count(*)::int FROM public."user" WHERE id = ANY($1::text[]) OR email = ANY($2::text[])) AS u,
         (SELECT count(*)::int FROM public."session" WHERE id = ANY($3::text[]) OR user_id = ANY($1::text[])) AS s`,
      [
        userIds,
        [users.A.email, users.B.email],
        SESSION_KEYS.map((k) => sessions[k].id),
      ],
    );
    if (num(r.rows[0], 'u') !== 0 || num(r.rows[0], 's') !== 0)
      return refuse('not-clean');
    return { clean: true };
  }
  const users = req.users ?? refuse('request-identity');
  const sessions = req.sessions ?? refuse('request-identity');
  await userRowsExact(c, users, false);
  const present = await sessionCensus(c, users, sessions, false);
  await accountsZero(c, [users.A.id, users.B.id]);
  const out: Record<string, unknown> = {};
  for (const k of SESSION_KEYS) {
    const want = sessions[k];
    const row = await sessionRow(c, want.id);
    if (
      row !== null &&
      (str(row, 'user_id') !== want.userId || !present.has(want.id))
    )
      return refuse('verify-mismatch');
    const state =
      want.state === 'valid'
        ? row !== null && row['valid'] === true
          ? 'valid'
          : refuse('verify-mismatch')
        : want.state === 'expired'
          ? row === null || row['valid'] === false
            ? 'expired'
            : refuse('verify-mismatch')
          : row === null
            ? 'revoked'
            : refuse('verify-mismatch');
    out[k] = {
      id: want.id,
      userId: want.userId,
      state,
      present: row !== null,
      expiresAt: row ? str(row, 'expires_at') : null,
      createdAt: row ? str(row, 'created_at') : null,
      updatedAt: row ? str(row, 'updated_at') : null,
    };
  }
  return { sessions: out };
}

async function runSessionMutation(c: Client, req: Request) {
  const users = req.users ?? refuse('request-identity');
  const sessions = req.sessions ?? refuse('request-identity');
  const key = req.sessionKey ?? refuse('request-session-key');
  const target = sessions[key];
  if (target.state !== 'valid') return refuse('request-state');
  await begin(c);
  try {
    await userRowsExact(c, users, true);
    const row = await sessionRow(c, target.id, true);
    if (
      row === null ||
      str(row, 'user_id') !== target.userId ||
      row['valid'] !== true
    )
      return refuse('session-missing');
    const dep = await sql(
      c,
      `SELECT count(*)::int AS n FROM public."admin_staff_session" WHERE auth_session_id = $1`,
      [target.id],
    ).catch(() => ({ rows: [{ n: -1 }] }));
    if (num(dep.rows[0], 'n') !== 0) return refuse('fk-dependency');
    let result: Frame;
    if (req.op === 'expire') {
      const u = await sql(
        c,
        `UPDATE public."session" SET expires_at = '${EXPIRED_AT}' WHERE id = $1 AND user_id = $2`,
        [target.id, target.userId],
      );
      if (u.rowCount !== 1) return refuse('mutation-count');
      const after = await sessionRow(c, target.id);
      if (
        after === null ||
        str(after, 'user_id') !== target.userId ||
        after['valid'] !== false ||
        str(after, 'expires_at') !== EXPIRED_AT
      )
        return refuse('mutation-verify');
      result = { sessionKey: key, state: 'expired', expiredAt: EXPIRED_AT };
    } else {
      const d = await sql(
        c,
        `DELETE FROM public."session" WHERE id = $1 AND user_id = $2`,
        [target.id, target.userId],
      );
      if (d.rowCount !== 1) return refuse('mutation-count');
      if ((await sessionRow(c, target.id)) !== null)
        return refuse('mutation-verify');
      result = { sessionKey: key, state: 'revoked' };
    }
    await sql(c, 'COMMIT');
    return result;
  } catch (error) {
    await sql(c, 'ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function runCleanup(c: Client, req: Request) {
  const users = req.users ?? refuse('request-identity');
  const sessions = req.sessions ?? refuse('request-identity');
  const userIds = [users.A.id, users.B.id];
  const sessionIds = SESSION_KEYS.map((k) => sessions[k].id);
  await begin(c);
  try {
    await userRowsExact(c, users, true);
    const present = await sessionCensus(c, users, sessions, true);
    // A2 valid present; A1 expired present-or-absent; B1 revoked absent.
    if (
      sessions.A2.state !== 'valid' ||
      !present.has(sessions.A2.id) ||
      sessions.A1.state !== 'expired' ||
      sessions.B1.state !== 'revoked' ||
      present.has(sessions.B1.id)
    )
      return refuse('cleanup-state');
    for (const k of ['A1', 'A2'] as const) {
      const row = await sessionRow(c, sessions[k].id);
      if (row !== null) {
        const valid = row['valid'] === true;
        if (valid !== (k === 'A2')) return refuse('cleanup-state');
      }
    }
    await accountsZero(c, userIds);
    await dependencyCensus(c, userIds, sessionIds);
    for (const k of SESSION_KEYS) {
      if (!present.has(sessions[k].id)) continue;
      const d = await sql(
        c,
        `DELETE FROM public."session" WHERE id = $1 AND user_id = $2`,
        [sessions[k].id, sessions[k].userId],
      );
      if (d.rowCount !== 1) return refuse('mutation-count');
    }
    for (const u of [users.A, users.B]) {
      const d = await sql(
        c,
        `DELETE FROM public."user" WHERE id = $1 AND email = $2 AND name = $3`,
        [u.id, u.email, u.name],
      );
      if (d.rowCount !== 1) return refuse('mutation-count');
    }
    await assertAbsent(c, req, users, sessionIds);
    await sql(c, 'COMMIT');
  } catch (error) {
    await sql(c, 'ROLLBACK').catch(() => undefined);
    throw error;
  }
  // Fresh read-only absence verification on the same admitted client.
  await assertAbsent(c, req, users, sessionIds);
  return { cleaned: true, verified: true };
}

async function assertAbsent(
  c: Client,
  req: Request,
  users: { A: Identity; B: Identity },
  sessionIds: string[],
) {
  const r = await sql(
    c,
    `SELECT
       (SELECT count(*)::int FROM public."user" WHERE id = ANY($1::text[]) OR email = ANY($2::text[])) AS u,
       (SELECT count(*)::int FROM public."session" WHERE id = ANY($3::text[]) OR user_id = ANY($1::text[])) AS s`,
    [[users.A.id, users.B.id], [users.A.email, users.B.email], sessionIds],
  );
  if (num(r.rows[0], 'u') !== 0 || num(r.rows[0], 's') !== 0)
    return refuse('cleanup-verify');
  if (!(await absentByEmail(c, req.runId))) return refuse('cleanup-verify');
}

/* ----------------------------------------------------------------- fault -- */

async function runFault(
  c: Client,
  req: Request,
  io: FixtureIO,
  tag: { operationId: string; sha256: string },
  deps: Pick<Deps, 'setTimeout' | 'clearTimeout'>,
): Promise<'released'> {
  void req;
  const respond = (type: string) => io.write({ type, ...tag });
  let open = false;
  let expired = false;
  let original: { pid: number; startUs: string } | null = null;
  let observed = false;
  let terminated = false;
  // One rollback attempt, shared by watchdog and release; errors propagate.
  let rolled: Promise<void> | null = null;
  const rollback = (): Promise<void> => {
    rolled ??= (async () => {
      if (!open) return;
      open = false;
      await sql(c, 'ROLLBACK');
    })();
    return rolled;
  };
  let watchdog: unknown;
  let expire: (() => void) | undefined;
  const expiredP = new Promise<null>((resolve) => {
    expire = () => resolve(null);
  });
  try {
    await sql(c, 'BEGIN');
    open = true;
    await sql(c, `SET LOCAL lock_timeout = '1000ms'`);
    await sql(c, `SET LOCAL statement_timeout = '1000ms'`);
    await sql(c, `SET LOCAL idle_in_transaction_session_timeout = '12000ms'`);
    await sql(c, `LOCK TABLE public."session" IN ACCESS EXCLUSIVE MODE`);
    // Independent watchdog from actual lock acquisition; never extended.
    watchdog = deps.setTimeout(() => {
      expired = true;
      expire?.();
      void rollback().catch(() => undefined);
    }, FAULT_LOCK_WATCHDOG_MS);
    respond('locked');

    const observe = async () => {
      await sql(c, 'SELECT pg_stat_clear_snapshot()');
      const r = await sql(
        c,
        `SELECT a.pid AS pid,
                (extract(epoch from a.backend_start)*1000000)::bigint::text AS start_us,
                a.query AS query
           FROM pg_stat_activity a
          WHERE a.datname = current_database() AND a.usename = current_user
            AND a.backend_type = 'client backend' AND a.wait_event_type = 'Lock'
            AND a.pid <> pg_backend_pid()
            AND pg_backend_pid() = ANY (pg_blocking_pids(a.pid))`,
      );
      if (r.rows.length !== 1) return refuse('fault-candidate');
      const row = r.rows[0];
      if (!/\bsession\b/i.test(str(row, 'query')))
        return refuse('fault-candidate');
      return { pid: num(row, 'pid'), startUs: str(row, 'start_us') };
    };

    for (let commands = 0; commands < MAX_FAULT_COMMANDS; commands += 1) {
      const line = await Promise.race([io.read(), expiredP]);
      if (line === null || expired) return refuse('fault-closed');
      let f: unknown;
      try {
        f = JSON.parse(line);
      } catch {
        return refuse('fault-frame');
      }
      if (
        !isObj(f) ||
        f['type'] !== 'command' ||
        f['operationId'] !== tag.operationId ||
        f['sha256'] !== tag.sha256
      )
        return refuse('fault-frame');
      const cmd = f['cmd'];
      if (cmd === 'observe') {
        if (terminated) return refuse('fault-frame');
        const seen = await observe();
        if (original === null) original = seen;
        else if (seen.pid !== original.pid || seen.startUs !== original.startUs)
          return refuse('fault-candidate'); // never a replacement borrower
        if (expired) return refuse('fault-closed');
        observed = true;
        respond('blocked');
      } else if (cmd === 'terminate') {
        if (!observed || original === null || terminated)
          return refuse('fault-candidate');
        const again = await observe();
        if (again.pid !== original.pid || again.startUs !== original.startUs)
          return refuse('fault-candidate');
        const t = await sql(
          c,
          `SELECT pg_terminate_backend($1::int, 1000) AS ok`,
          [original.pid],
        );
        if (t.rows[0]?.['ok'] !== true) return refuse('fault-terminate');
        await sql(c, 'SELECT pg_stat_clear_snapshot()');
        const gone = await sql(
          c,
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE pid = $1::int AND (extract(epoch from backend_start)*1000000)::bigint::text = $2`,
          [original.pid, original.startUs],
        );
        if (num(gone.rows[0], 'n') !== 0) return refuse('fault-terminate');
        if (expired) return refuse('fault-closed');
        terminated = true;
        respond('terminated'); // nonterminal
      } else if (cmd === 'release') {
        if (!terminated || expired) return refuse('fault-frame');
        await rollback(); // errors propagate; positive frame is the core's job
        return 'released';
      } else return refuse('fault-frame');
    }
    return refuse('fault-command-budget');
  } finally {
    if (watchdog) deps.clearTimeout(watchdog);
    await rollback().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ gate -- */

async function readGate(
  io: FixtureIO,
  deps: Pick<Deps, 'setTimeout' | 'clearTimeout'>,
): Promise<string | null> {
  let timer: unknown;
  try {
    return await Promise.race([
      io.read(),
      new Promise<null>((resolve) => {
        timer = deps.setTimeout(() => resolve(null), OPENED_TO_PROCEED_MS);
      }),
    ]);
  } finally {
    if (timer) deps.clearTimeout(timer);
  }
}

function envBinding(req: Request) {
  const cfg = readAuthConfig(process.env);
  if (cfg.origin !== `http://127.0.0.1:${req.gamePort}`)
    return refuse('env-origin');
  if (cfg.cookiePrefix !== req.slot) return refuse('env-cookie-prefix');
  const env = process.env;
  if (req.mode === 'ordinary-disabled') {
    if (D08_ENV.some((n) => env[n] !== undefined)) return refuse('env-mode');
  } else if (
    !env['OFFSCREEN_D08_API_FIXTURE'] ||
    env['OFFSCREEN_D08_API_NAMESPACE'] !== req.namespace ||
    env['OFFSCREEN_D08_API_GAME_PORT'] !== String(req.gamePort) ||
    !UUID.test(env['OFFSCREEN_DEV_D08_LAUNCH_ID'] ?? '')
  )
    return refuse('env-mode');
}

function dbBinding() {
  const config = readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' });
  const url = new URL(config.connectionString);
  return {
    config,
    db: decodeURIComponent(url.pathname.slice(1)),
    role: decodeURIComponent(url.username),
  };
}

const REAL_DEPS: Deps = {
  fetch: (...a) => fetch(...a),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  openDatabase: () => {
    const binding = dbBinding();
    return {
      database: createDatabase(binding.config, () => undefined),
      db: binding.db,
      role: binding.role,
    };
  },
  bind: envBinding,
};

/**
 * Single entry used by the fixed native bootstrap. Returns after writing exactly the closed
 * frame sequence; never throws a message-bearing error.
 */
export async function runFixtureCommand(
  request: unknown,
  io?: FixtureIO,
): Promise<void> {
  if (!io) throw new Error('d08 fixture helper requires a frame transport');
  return runCore(request, io, REAL_DEPS);
}

/** Distinctly test-only: same parser, gate, SQL, runFault and terminal ordering. */
export async function runFixtureCommandForTest(
  request: unknown,
  io: FixtureIO,
  deps: Partial<Deps>,
): Promise<void> {
  return runCore(request, io, { ...REAL_DEPS, ...deps });
}

async function runCore(
  request: unknown,
  io: FixtureIO,
  deps: Deps,
): Promise<void> {
  const sha256 = createHash('sha256')
    .update(readFileSync(fileURLToPath(import.meta.url)))
    .digest('hex');
  let operationId = '00000000-0000-0000-0000-000000000000';
  if (isObj(request) && typeof request['operationId'] === 'string')
    operationId = request['operationId'];
  const tag = { operationId, sha256 };
  const refused = (code: string) => io.write({ type: 'refused', code, ...tag });
  let req: Request;
  try {
    req = parseRequest(request);
    if (!SHA256.test(sha256)) refuse('helper-digest');
  } catch (error) {
    refused(error instanceof Refusal ? error.code : 'helper-fault');
    return;
  }

  if (req.op === 'http') {
    try {
      const result = await runHttp(req, deps.fetch);
      io.write({ type: 'result', result, ...tag });
    } catch (error) {
      refused(error instanceof Refusal ? error.code : 'http-failed');
    }
    return;
  }

  let database: Database | null = null;
  let client: Client | null = null;
  let broken = false;
  let cleaned = false;
  /** Release the one client then close the one pool; both attempted, errors propagate. */
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    let failure: unknown = null;
    try {
      client?.release(broken ? true : undefined);
    } catch (e) {
      failure = e;
      broken = true;
    }
    try {
      await database?.close();
    } catch (e) {
      failure ??= e;
    }
    if (failure !== null) throw failure;
  };
  try {
    // No DB effect or auth init before a valid proceed.
    deps.bind(req);
    const opened_ = deps.openDatabase();
    database = opened_.database;
    client = await connectOnce(database);
    const opened = await proveIdentity(client, opened_.db, opened_.role);
    io.write({
      type: 'opened',
      backendPid: opened.pid,
      backendStartUs: opened.startUs,
      ...tag,
    });
    const line = await readGate(io, deps);
    let gate: unknown = null;
    try {
      gate = line === null ? null : JSON.parse(line);
    } catch {
      gate = null;
    }
    if (
      !isObj(gate) ||
      gate['operationId'] !== operationId ||
      gate['sha256'] !== sha256 ||
      (gate['type'] !== 'proceed' && gate['type'] !== 'abort')
    ) {
      return; // absent/malformed gate: close with no effects (finally cleans up)
    }
    if (gate['type'] === 'abort') {
      await cleanup();
      io.write({ type: 'aborted', ...tag });
      return;
    }

    if (req.op === 'fault') {
      await runFault(client, req, io, tag, deps);
      await cleanup();
      io.write({ type: 'released', ...tag });
      return;
    }
    let result: unknown;
    if (req.op === 'preflight') {
      if (!(await absentByEmail(client, req.runId)))
        return refuse('not-absent');
      result = { absent: true };
    } else if (req.op === 'seed') {
      result = await runSeed(client, req);
    } else if (req.op === 'verify') {
      result = await runVerify(client, req);
    } else if (req.op === 'cleanup') {
      result = await runCleanup(client, req);
    } else {
      result = await runSessionMutation(client, req);
    }
    await cleanup();
    io.write({ type: 'result', result, ...tag });
  } catch (error) {
    broken = true;
    refused(error instanceof Refusal ? error.code : 'helper-fault');
  } finally {
    // The original pool is the sole owner of release/end; never reconnect or retry.
    try {
      await cleanup();
    } catch {
      /* already refused above; no positive frame was or will be written */
    }
  }
}
