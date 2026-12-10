// AUTHN-SAFE-01 H04 disposable specimen (historical evidence): state written by the previous
// Better Auth 1.7.5 is used by the 1.7.30 product instance. Needs ONE disposable PostgreSQL
// superuser URL as argv[2] and built authn/db packages. Prerequisite: better-auth@1.7.5 is NOT a
// product dependency; the run used the copy left in the workspace store from the 1.7.5 lockfile
// (node_modules/.pnpm/better-auth@1.7.5_*). To rerun after pruning, check out the pre-AUTHN-SAFE-01
// lockfile in a scratch worktree, `pnpm install`, and run there with this specimen copied in.
// Creates and drops one uniquely named database. GitHub is an in-process stand-in on fetch.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The repository root is the nearest ancestor with pnpm-workspace.yaml (open or archived path).
let ROOT = dirname(fileURLToPath(import.meta.url));
while (!existsSync(join(ROOT, 'pnpm-workspace.yaml'))) {
  assert.notEqual(dirname(ROOT), ROOT, 'repository root not found');
  ROOT = dirname(ROOT);
}
const ADMIN_URL = process.argv[2];
assert.ok(
  ADMIN_URL,
  'usage: node sdk-transition.mjs <disposable superuser URL>',
);
const store = join(ROOT, 'node_modules/.pnpm');
const old = join(
  store,
  readdirSync(store).find((d) => d.startsWith('better-auth@1.7.5_')),
  'node_modules',
);
const load = (path) => import(pathToFileURL(path).href);
const oldAuth = await load(join(old, 'better-auth/dist/index.mjs'));
const oldAdapter = await load(
  join(old, '@better-auth/drizzle-adapter/dist/index.mjs'),
);
const oldDrizzle = await load(join(old, 'drizzle-orm/node-postgres/index.js'));
const { default: pg } = await load(join(old, 'pg/lib/index.js')).then((m) => ({
  default: m.default ?? m,
}));
const schema = await load(
  join(ROOT, 'packages/platform/authn/dist/src/db/tables.js'),
);
const authn = await load(
  join(ROOT, 'packages/platform/authn/dist/src/index.js'),
);
const { createDatabase, readDatabaseConfig } = await load(
  join(ROOT, 'packages/foundation/db/dist/src/index.js'),
);
assert.equal(
  JSON.parse(readFileSync(join(old, 'better-auth/package.json'))).version,
  '1.7.5',
);

const ORIGIN = 'http://localhost:3000';
const SECRET = 'transition-placeholder-secret-1234567890ab';
const dbName = `authn_transition_${randomBytes(4).toString('hex')}`;
const dbUrl = Object.assign(new URL(ADMIN_URL), {
  pathname: `/${dbName}`,
}).toString();

// ---- GitHub stand-in
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== 'github.com' && url.hostname !== 'api.github.com') {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      throw new Error(`refused external fetch: ${url.host}`);
    return realFetch(input, init);
  }
  const body = (value) =>
    new Response(JSON.stringify(value), {
      headers: { 'content-type': 'application/json' },
    });
  if (url.pathname === '/login/oauth/access_token')
    return body({
      access_token: 'gho_previous_token',
      token_type: 'bearer',
      scope: 'read:user,user:email',
    });
  if (url.pathname === '/user')
    return body({
      id: 4242,
      login: 'prev',
      name: 'Previous User',
      email: 'prev@example.test',
      avatar_url: null,
    });
  return body([{ email: 'prev@example.test', primary: true, verified: true }]);
};

const cookieJar = new Map();
const take = (response) => {
  for (const line of response.headers.getSetCookie()) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    cookieJar.set(pair.slice(0, i), pair.slice(i + 1));
  }
};
const cookies = () => [...cookieJar].map(([k, v]) => `${k}=${v}`).join('; ');
async function signIn(handler) {
  const start = await handler(
    new Request(`${ORIGIN}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        cookie: cookies(),
        'x-offscreen-client-ip': '127.0.0.9',
      },
      body: JSON.stringify({ provider: 'github', callbackURL: '/library' }),
    }),
  );
  assert.equal(start.status, 200);
  take(start);
  const state = new URL((await start.json()).url).searchParams.get('state');
  const callback = await handler(
    new Request(`${ORIGIN}/api/auth/callback/github?code=c&state=${state}`, {
      headers: { cookie: cookies(), 'x-offscreen-client-ip': '127.0.0.9' },
    }),
  );
  assert.equal(callback.status, 302);
  take(callback);
}

const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
await admin.query(`CREATE DATABASE ${dbName}`);
const receipt = {};
let oldPool;
let product;
try {
  // The existing schema: the baseline migration that created the Authn tables.
  const ddl = readFileSync(
    join(ROOT, 'packages/foundation/db/migrations/0000_initial.sql'),
    'utf8',
  );
  oldPool = new pg.Pool({ connectionString: dbUrl });
  for (const statement of ddl.split('--> statement-breakpoint')) {
    if (statement.trim()) await oldPool.query(statement);
  }

  // 1. The previous SDK with the previous product options (main before AUTHN-SAFE-01) writes state.
  const previous = oldAuth.betterAuth({
    appName: 'Offscreen RPG',
    baseURL: ORIGIN,
    basePath: '/api/auth',
    secret: SECRET,
    trustedOrigins: [ORIGIN],
    database: oldAdapter.drizzleAdapter(oldDrizzle.drizzle(oldPool), {
      provider: 'pg',
      schema,
    }),
    socialProviders: {
      github: { clientId: 'c', clientSecret: 's', scope: ['user:email'] },
    },
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: false,
      ipAddress: { ipAddressHeaders: ['x-offscreen-client-ip'] },
    },
    rateLimit: { enabled: true, storage: 'database', window: 60, max: 60 },
    logger: { disabled: true },
  });
  await signIn(previous.handler);
  const oldCookie = cookies();
  const oldSession = await previous.api.getSession({
    headers: new Headers({ cookie: oldCookie }),
  });
  const {
    rows: [stored],
  } = await oldPool.query(
    `SELECT id, user_id, access_token FROM account WHERE account_id = '4242'`,
  );
  assert.notEqual(
    stored.access_token,
    'gho_previous_token',
    '1.7.5 stored the token encrypted',
  );
  receipt.previous = {
    version: '1.7.5',
    userId: oldSession.user.id,
    tokenEncrypted: true,
  };

  // 2. The 1.7.30 product instance over the same rows.
  const database = createDatabase(
    readDatabaseConfig({ DATABASE_URL: dbUrl }),
    () => {},
  );
  product = {
    database,
    auth: authn.createAuth(database.db, {
      origin: ORIGIN,
      secret: SECRET,
      githubClientId: 'c',
      githubClientSecret: 's',
    }),
  };
  const resolved = await authn.resolveSession(
    product.auth,
    new Headers({ cookie: oldCookie }),
  );
  assert.equal(resolved.status, 'authenticated');
  assert.equal(resolved.actor.userId, oldSession.user.id);
  const token = await product.auth.api.getAccessToken({
    body: { accountId: stored.id, userId: oldSession.user.id },
  });
  assert.equal(
    token.accessToken,
    'gho_previous_token',
    '1.7.30 decrypts the 1.7.5 token',
  );
  // A new 1.7.30 sign-in of the same GitHub identity reaches the same user and account.
  cookieJar.clear();
  await signIn(product.auth.handler);
  const fresh = await authn.resolveSession(
    product.auth,
    new Headers({ cookie: cookies() }),
  );
  assert.equal(fresh.actor.userId, oldSession.user.id);
  const {
    rows: [{ users, accounts }],
  } = await oldPool.query(
    `SELECT (SELECT count(*) FROM "user")::int users, (SELECT count(*) FROM account)::int accounts`,
  );
  assert.deepEqual({ users, accounts }, { users: 1, accounts: 1 });
  // And it revokes the session that 1.7.5 issued.
  const out = await product.auth.handler(
    new Request(`${ORIGIN}/api/auth/sign-out`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        cookie: oldCookie,
        'x-offscreen-client-ip': '127.0.0.9',
      },
      body: '{}',
    }),
  );
  assert.equal(out.status, 200);
  assert.equal(
    (
      await authn.resolveSession(
        product.auth,
        new Headers({ cookie: oldCookie }),
      )
    ).status,
    'unauthenticated',
  );
  receipt.current = {
    version: '1.7.30',
    previousCookieAccepted: true,
    sameUser: true,
    previousTokenDecrypted: true,
    newSignInSameIdentity: true,
    previousSessionRevoked: true,
  };
  console.log(JSON.stringify({ result: 'PASS', ...receipt }, null, 2));
} finally {
  globalThis.fetch = realFetch;
  await product?.database.close();
  await oldPool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await admin.end();
}
