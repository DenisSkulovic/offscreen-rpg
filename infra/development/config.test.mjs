import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { after, before, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  disableAdmin,
  localDatabase,
  safeMessage,
  setupAdmin,
} from './admin-setup.mjs';
import {
  adminDatabaseUrl,
  assertScriptedPlayFunding,
  createAdminProfile,
  emit,
  findAdminProfile,
  readAdminProfile,
  initializeHostIdentity,
  projectName,
  readPlayMode,
  readPlayProviderKey,
  readRole,
  SENTINEL,
  setup,
  setupHost,
  setupPlay,
  setupService,
} from './config.mjs';
import { identityPaths } from './host-identity.mjs';

const ROLES = ['compose', 'postgres', 'api', 'migrate', 'web'];
const FILES = ROLES.map((role) => `.env.${role}`);
const roots = [];
function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-dev-config-'));
  roots.push(root);
  return root;
}
after(() =>
  roots.forEach((root) => rmSync(root, { recursive: true, force: true })),
);
const options = (
  webPort = '3100',
  apiPort = '3101',
  postgresPort = '15432',
) => ({
  context: 'desktop-linux',
  webPort,
  apiPort,
  postgresPort,
});
const write = (root, name, text) =>
  writeFileSync(join(root, name), text, { mode: 0o600 });
const snapshot = (root) =>
  Object.fromEntries(
    FILES.map((name) => [name, readFileSync(join(root, name), 'utf8')]),
  );

let root;
before(() => {
  root = checkout();
  setupHost(root, options());
});

test('setup writes five private files and a host identity derived from the canonical checkout', () => {
  for (const name of FILES) {
    assert.equal(statSync(join(root, name)).mode & 0o777, 0o600, name);
  }
  assert.ok(existsSync(identityPaths(root).cert));
  const compose = readRole(root, 'compose');
  assert.equal(compose.COMPOSE_PROJECT_NAME, projectName(root));
  assert.match(compose.COMPOSE_PROJECT_NAME, /^offscreen-[0-9a-f]{16}$/);
  assert.equal(compose.POSTGRES_PORT, '15432');
  assert.equal(compose.API_PORT, '3101');
  assert.notEqual(projectName(root), projectName(checkout()));
});

test('each role receives only its own variables and the explicit HTTPS upstream', () => {
  assert.deepEqual(Object.keys(readRole(root, 'web')).sort(), [
    'API_INTERNAL_URL',
    'PORT',
  ]);
  assert.equal(
    readRole(root, 'web').API_INTERNAL_URL,
    'https://127.0.0.1:3101',
  );
  assert.equal(readRole(root, 'api').API_PORT, '3101');
  assert.deepEqual(Object.keys(readRole(root, 'migrate')).sort(), [
    'DATABASE_URL',
    'DB_MIGRATE_EXPECTED_DATABASE',
    'DB_MIGRATE_EXPECTED_ROLE',
  ]);
  const api = readRole(root, 'api');
  assert.match(
    api.DATABASE_URL,
    /^postgresql:\/\/game_runtime:[^@]+@127\.0\.0\.1:15432\/game$/,
  );
  assert.equal(api.APP_ORIGIN, 'http://127.0.0.1:3100');
  assert.equal(api.BETTER_AUTH_COOKIE_PREFIX, projectName(root));
  assert.ok(api.BETTER_AUTH_SECRET.length >= 32);
  const migrate = readRole(root, 'migrate');
  assert.match(migrate.DATABASE_URL, /^postgresql:\/\/game_migrate:/);
  assert.notEqual(
    new URL(migrate.DATABASE_URL).password,
    new URL(api.DATABASE_URL).password,
  );
  for (const forbidden of [
    'DB_MIGRATION_URL',
    'DB_STATEMENT_TIMEOUT_MS',
    'DB_CONNECT_TIMEOUT_MS',
  ]) {
    assert.ok(!(forbidden in migrate), forbidden);
  }
  assert.ok(!('DATABASE_URL' in readRole(root, 'web')));
});

function entries(role) {
  const parts = emit(root, role).split('\0');
  assert.equal(parts.pop(), '');
  assert.equal(parts.pop(), SENTINEL);
  return parts;
}

test('emit is NUL-delimited, ends with the sentinel and derives identity entries per role', () => {
  const web = entries('web');
  assert.deepEqual(web.map((entry) => entry.split('=')[0]).sort(), [
    'API_INTERNAL_URL',
    'NODE_OPTIONS',
    'PORT',
    'SSL_CERT_DIR',
    'SSL_CERT_FILE',
  ]);
  assert.ok(!web.join('\n').includes('key.pem'));
  assert.ok(!web.join('\n').includes('BEGIN'));
  const api = entries('api').map((entry) => entry.split('=')[0]);
  assert.ok(api.includes('DEV_API_TLS_CERT_FILE'));
  assert.ok(api.includes('DEV_API_TLS_KEY_FILE'));
  assert.ok(!api.includes('NODE_OPTIONS'));
  for (const role of ['compose', 'postgres', 'migrate']) {
    assert.ok(!entries(role).join('\n').includes('DEV_API_TLS'), role);
  }
});

test('Web emission never needs the key; API emission refuses a mismatched key', () => {
  const copy = checkout();
  setupHost(copy, options('3110', '3111', '15440'));
  const { key } = identityPaths(copy);
  writeFileSync(key, 'garbage');
  assert.ok(emit(copy, 'web').endsWith(`${SENTINEL}\0`));
  assert.throws(() => emit(copy, 'api'), /malformed/);
});

test('setup refuses to overwrite, adopt or accept bad input', () => {
  const before = snapshot(root);
  assert.throws(() => setupHost(root, options()), /already exists/);
  assert.throws(() => setup(root, options()), /already exists/);
  assert.deepEqual(snapshot(root), before);
  // identity exists but roles absent: nothing is written
  const partial = checkout();
  setupHost(partial, options());
  for (const name of FILES) rmSync(join(partial, name));
  assert.throws(
    () => setupHost(partial, options('3200', '3201', '15500')),
    /already exists/,
  );
  assert.ok(!existsSync(join(partial, '.env.compose')));
  const fresh = checkout();
  const good = options();
  for (const bad of [
    { ...good, context: '' },
    { ...good, context: 'a b' },
    { ...good, webPort: '0' },
    { ...good, webPort: '1023' },
    { ...good, webPort: '65536' },
    { ...good, webPort: '03100' },
    { ...good, apiPort: '03101' },
    { ...good, apiPort: ' 3101' },
    { ...good, apiPort: '3101x' },
    { ...good, apiPort: '3100' },
    { ...good, postgresPort: '3101' },
    { ...good, postgresPort: '3100' },
    { ...good, apiPort: undefined },
  ]) {
    assert.throws(() => setup(fresh, bad), undefined, JSON.stringify(bad));
  }
  for (const name of FILES) assert.ok(!existsSync(join(fresh, name)), name);
});

test('a copied configuration, loose mode, unknown key and symlink are refused without echoing values', () => {
  const copy = checkout();
  for (const name of FILES)
    write(copy, name, readFileSync(join(root, name), 'utf8'));
  assert.throws(() => readRole(copy, 'web'), /another checkout/);

  const loose = checkout();
  setup(loose, options('3200', '3201', '15433'));
  chmodSync(join(loose, '.env.web'), 0o644);
  assert.throws(() => readRole(loose, 'web'), /group or others/);
  chmodSync(join(loose, '.env.web'), 0o600);

  write(
    loose,
    '.env.web',
    'PORT=3200\nAPI_INTERNAL_URL=https://127.0.0.1:3201\nEXTRA=1\n',
  );
  assert.throws(() => readRole(loose, 'web'), /exactly the expected keys/);

  for (const url of [
    'http://127.0.0.1:3201',
    'https://127.0.0.1:9999',
    'https://localhost:3201',
  ]) {
    write(loose, '.env.web', `PORT=3200\nAPI_INTERNAL_URL=${url}\n`);
    assert.throws(
      () => readRole(loose, 'web'),
      /API_INTERNAL_URL does not match/,
      url,
    );
  }

  const linked = checkout();
  setup(linked, options('3300', '3301', '15434'));
  rmSync(join(linked, '.env.web'));
  symlinkSync(join(root, '.env.web'), join(linked, '.env.web'));
  assert.throws(() => readRole(linked, 'web'), /regular file/);
});

test('literal grammar rejects every ambiguous construct without echoing it', () => {
  const dir = checkout();
  setup(dir, options('3400', '3401', '15435'));
  const good = 'PORT=3400\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n';
  for (const bad of [
    good + 'PORT=3400\n',
    'PORT="3400"\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
    "PORT='3400'\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n",
    'PORT=${WEB}\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
    'PORT=3400 # c\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
    'PORT=3400\\n\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
    '# c\n' + good,
    'export PORT=3400\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
    good + '\n',
    good.slice(0, -1),
    good.replace('\n', '\r\n'),
    good.replace('3400', '34\u000000'),
    'PORT=\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
    'PORT=34 00\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n',
  ]) {
    write(dir, '.env.web', bad);
    assert.throws(
      () => readRole(dir, 'web'),
      (error) => !/3400|3401|127\.0\.0\.1/.test(error.message),
      JSON.stringify(bad),
    );
  }
  write(dir, '.env.web', good);
  assert.ok(readRole(dir, 'web'));
});

test('secondary reads use the same private reader and refuse unsafe or malformed siblings', () => {
  const dir = checkout();
  setup(dir, options('3500', '3501', '15436'));
  const compose = readFileSync(join(dir, '.env.compose'), 'utf8');
  const postgres = readFileSync(join(dir, '.env.postgres'), 'utf8');
  chmodSync(join(dir, '.env.compose'), 0o666);
  assert.throws(() => readRole(dir, 'web'), /group or others/);
  chmodSync(join(dir, '.env.compose'), 0o600);
  write(dir, '.env.compose', compose + compose.split('\n')[0] + '\n');
  assert.throws(() => readRole(dir, 'web'), /repeat a key/);
  write(dir, '.env.compose', compose);
  chmodSync(join(dir, '.env.postgres'), 0o640);
  assert.throws(() => readRole(dir, 'api'), /group or others/);
  assert.throws(() => readRole(dir, 'migrate'), /group or others/);
  chmodSync(join(dir, '.env.postgres'), 0o600);
  rmSync(join(dir, '.env.postgres'));
  symlinkSync(join(root, '.env.postgres'), join(dir, '.env.postgres'));
  assert.throws(() => readRole(dir, 'api'), /regular file/);
  rmSync(join(dir, '.env.postgres'));
  write(dir, '.env.postgres', postgres);
  assert.ok(readRole(dir, 'api'));
  // mode 0400 is accepted
  chmodSync(join(dir, '.env.web'), 0o400);
  assert.ok(readRole(dir, 'web'));
});

test('a credential that does not match .env.postgres, or a malformed one, is refused', () => {
  const other = checkout();
  setup(other, options('3600', '3601', '15437'));
  const a = 'a'.repeat(43);
  write(
    other,
    '.env.postgres',
    `POSTGRES_PASSWORD=${a}\nGAME_MIGRATE_PASSWORD=${'b'.repeat(43)}\nGAME_RUNTIME_PASSWORD=${'c'.repeat(43)}\n`,
  );
  assert.throws(() => readRole(other, 'api'), /credential does not match/);
  assert.throws(() => readRole(other, 'migrate'), /credential does not match/);
  assert.equal(
    readRole(other, 'postgres').GAME_MIGRATE_PASSWORD,
    'b'.repeat(43),
  );
  write(
    other,
    '.env.postgres',
    'POSTGRES_PASSWORD=a\nGAME_MIGRATE_PASSWORD=b\nGAME_RUNTIME_PASSWORD=c\n',
  );
  assert.throws(() => readRole(other, 'postgres'), /generated base64url/);
  // alternate URL targets and query/hash are refused
  const dir = checkout();
  setup(dir, options('3700', '3701', '15438'));
  const url = readRole(dir, 'migrate').DATABASE_URL;
  for (const bad of [
    `${url}?sslmode=disable`,
    `${url}#x`,
    url.replace('15438', '15439'),
    url.replace('/game', '/other'),
    url.replace('127.0.0.1', 'localhost'),
    url.replace('game_migrate', 'game_runtime'),
  ]) {
    write(
      dir,
      '.env.migrate',
      `DATABASE_URL=${bad}\nDB_MIGRATE_EXPECTED_DATABASE=game\nDB_MIGRATE_EXPECTED_ROLE=game_migrate\n`,
    );
    assert.throws(
      () => readRole(dir, 'migrate'),
      /DATABASE_URL does not match|literal KEY=value/,
      bad,
    );
  }
});

function legacyCheckout() {
  const dir = checkout();
  setup(dir, options('3800', '3801', '15441'));
  // Reproduce the E1 DB-only shape: no API_PORT in compose, fixed API port 3001 in the host roles.
  write(
    dir,
    '.env.compose',
    readFileSync(join(dir, '.env.compose'), 'utf8').replace(
      'API_PORT=3801\n',
      '',
    ),
  );
  write(
    dir,
    '.env.api',
    readFileSync(join(dir, '.env.api'), 'utf8').replace(
      'API_PORT=3801',
      'API_PORT=3001',
    ),
  );
  write(dir, '.env.web', 'PORT=3800\nAPI_INTERNAL_URL=http://127.0.0.1:3001\n');
  return dir;
}

test('the E1 DB-only shape stays valid for DB roles and refuses API/Web host roles', () => {
  const dir = legacyCheckout();
  for (const role of ['compose', 'postgres', 'migrate'])
    assert.ok(readRole(dir, role), role);
  assert.ok(emit(dir, 'migrate').endsWith(`${SENTINEL}\0`));
  for (const role of ['api', 'web'])
    assert.throws(() => readRole(dir, role), /DB-only configuration/, role);
  assert.throws(() => emit(dir, 'web'), /DB-only configuration/);
  // legacy collision and bounds are preserved: 3001 is reserved, ports 1..65535 stay valid
  write(
    dir,
    '.env.compose',
    readFileSync(join(dir, '.env.compose'), 'utf8').replace(
      'WEB_PORT=3800',
      'WEB_PORT=3001',
    ),
  );
  assert.throws(() => readRole(dir, 'migrate'), /must differ/);
  write(
    dir,
    '.env.compose',
    readFileSync(join(dir, '.env.compose'), 'utf8').replace(
      'WEB_PORT=3001',
      'WEB_PORT=80',
    ),
  );
  assert.ok(readRole(dir, 'compose'));
});

test('manual upgrade then host-identity initializes only the identity and rewrites nothing', () => {
  const dir = legacyCheckout();
  assert.throws(() => initializeHostIdentity(dir), /DB-only configuration/);
  assert.ok(!existsSync(identityPaths(dir).dir));
  // owner updates the three non-secret fields by hand
  const before = snapshot(dir);
  write(
    dir,
    '.env.compose',
    before['.env.compose'].replace(
      'POSTGRES_PORT=15441',
      'API_PORT=3801\nPOSTGRES_PORT=15441',
    ),
  );
  write(
    dir,
    '.env.api',
    before['.env.api'].replace('API_PORT=3001', 'API_PORT=3801'),
  );
  write(
    dir,
    '.env.web',
    'PORT=3800\nAPI_INTERNAL_URL=https://127.0.0.1:3801\n',
  );
  const upgraded = snapshot(dir);
  const upgradedApiUrl = readRole(dir, 'api').DATABASE_URL;
  assert.throws(
    () => emit(dir, 'api'),
    /missing or unreadable|regular file|real directory/,
  );
  initializeHostIdentity(dir);
  assert.deepEqual(snapshot(dir), upgraded);
  assert.equal(readRole(dir, 'api').DATABASE_URL, upgradedApiUrl);
  assert.ok(emit(dir, 'api').endsWith(`${SENTINEL}\0`));
  assert.throws(() => initializeHostIdentity(dir), /already exists/);
});

test('host-identity refuses disagreeing roles without creating an identity', () => {
  const dir = checkout();
  setup(dir, options('3900', '3901', '15442'));
  write(
    dir,
    '.env.web',
    'PORT=3900\nAPI_INTERNAL_URL=https://127.0.0.1:3999\n',
  );
  assert.throws(
    () => initializeHostIdentity(dir),
    /API_INTERNAL_URL does not match/,
  );
  assert.ok(!existsSync(identityPaths(dir).dir));
});

const REDIS_FILES = [
  '.env.redis.ports',
  '.env.redis.probe',
  '.env.redis.runtime',
];
const sha = (text) => createHash('sha256').update(text).digest('hex');
const aclPath = (dir) =>
  join(dir, '.offscreen-dev-runtime', 'redis', 'users.acl');
function dbOnly(web = '3100', api = '3101', pg = '15432') {
  const dir = checkout();
  setup(dir, options(web, api, pg));
  return dir;
}
function lines(dir, role) {
  const parts = emit(dir, role).split('\0');
  parts.pop();
  assert.equal(parts.pop(), SENTINEL);
  return parts;
}

test('setupService creates three private role files and a hashes-only ACL with the exact grants', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'redis', { port: '16379' });
  assert.equal(project, projectName(dir));
  for (const name of REDIS_FILES)
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  assert.equal(
    statSync(join(dir, '.offscreen-dev-runtime', 'redis')).mode & 0o777,
    0o700,
  );
  assert.equal(statSync(aclPath(dir)).mode & 0o777, 0o444);
  const probe = readRole(dir, 'redisProbe').REDISCLI_AUTH;
  const runtimeUrl = readRole(dir, 'redisRuntime').CACHE_REDIS_URL;
  const runtime = new URL(runtimeUrl);
  assert.equal(runtime.username, 'cache');
  assert.equal(runtime.hostname, '127.0.0.1');
  assert.equal(runtime.port, '16379');
  assert.notEqual(runtime.password, probe);
  const acl = readFileSync(aclPath(dir), 'utf8');
  assert.equal(
    acl,
    [
      'user default off',
      `user cache on #${sha(runtime.password)} ~* &story:*:hint -@all +get +set +del +ping +client|setinfo +publish +subscribe +unsubscribe`,
      `user probe on #${sha(probe)} -@all +ping`,
      '',
    ].join('\n'),
  );
  assert.ok(!acl.includes(probe) && !acl.includes(runtime.password));
  assert.ok(!acl.includes('~cache:'));
});

test('redis role emissions carry only their own keys and the runtime role is never in API or Web', () => {
  const dir = checkout();
  setupHost(dir, options());
  setupService(dir, 'redis', { port: '16379' });
  const keys = (role) => lines(dir, role).map((entry) => entry.split('=')[0]);
  assert.deepEqual(keys('redisPorts'), ['COMPOSE_PROJECT_NAME', 'REDIS_PORT']);
  assert.deepEqual(keys('redisProbe'), ['REDISCLI_AUTH']);
  assert.deepEqual(keys('redisRuntime'), ['CACHE_REDIS_URL']);
  for (const role of ['api', 'web', 'compose', 'postgres', 'migrate']) {
    for (const entry of lines(dir, role))
      assert.ok(!/REDIS|CACHE_REDIS/.test(entry), `${role} ${entry}`);
  }
  assert.ok(
    readFileSync(join(dir, '.env.redis.ports'), 'utf8').endsWith('=16379\n'),
  );
});

test('redis setup is exclusive and any partial state refuses without writing', () => {
  const dir = dbOnly();
  setupService(dir, 'redis', { port: '16379' });
  const before = REDIS_FILES.map((name) =>
    readFileSync(join(dir, name), 'utf8'),
  );
  const acl = readFileSync(aclPath(dir), 'utf8');
  assert.throws(
    () => setupService(dir, 'redis', { port: '16380' }),
    /already exists/,
  );
  assert.deepEqual(
    REDIS_FILES.map((name) => readFileSync(join(dir, name), 'utf8')),
    before,
  );
  assert.equal(readFileSync(aclPath(dir), 'utf8'), acl);
  for (const name of REDIS_FILES) {
    const partial = dbOnly();
    write(partial, name, 'X=1\n');
    assert.throws(
      () => setupService(partial, 'redis', { port: '16379' }),
      /already exists/,
      name,
    );
    assert.deepEqual(
      REDIS_FILES.filter((file) => existsSync(join(partial, file))),
      [name],
    );
    assert.ok(!existsSync(join(partial, '.offscreen-dev-runtime', 'redis')));
  }
  const dirOnly = dbOnly();
  mkdirSync(join(dirOnly, '.offscreen-dev-runtime', 'redis'), {
    recursive: true,
  });
  assert.throws(
    () => setupService(dirOnly, 'redis', { port: '16379' }),
    /already exists/,
  );
  for (const name of REDIS_FILES) assert.ok(!existsSync(join(dirOnly, name)));
  assert.throws(
    () => setupService(dbOnly(), 'object-store', { port: '16379' }),
    /unknown optional service/,
  );
});

test('redis port grammar and collisions with base and other optional metadata refuse before writing', () => {
  const dir = dbOnly();
  for (const bad of [
    '1023',
    '65536',
    '016379',
    ' 16379',
    '16379x',
    '',
    undefined,
    '3100',
    '3101',
    '15432',
  ]) {
    assert.throws(
      () => setupService(dir, 'redis', { port: bad }),
      undefined,
      String(bad),
    );
  }
  const project = projectName(dir);
  write(
    dir,
    '.env.objects.ports',
    `COMPOSE_PROJECT_NAME=${project}\nOBJECT_STORAGE_PORT=18333\n`,
  );
  write(
    dir,
    '.env.temporal.ports',
    `COMPOSE_PROJECT_NAME=${project}\nTEMPORAL_PORT=17233\nTEMPORAL_UI_PORT=18233\n`,
  );
  for (const taken of ['18333', '17233', '18233'])
    assert.throws(
      () => setupService(dir, 'redis', { port: taken }),
      /other optional/,
      taken,
    );
  for (const name of REDIS_FILES) assert.ok(!existsSync(join(dir, name)));
  assert.ok(!existsSync(join(dir, '.offscreen-dev-runtime', 'redis')));
  setupService(dir, 'redis', { port: '16379' });
});

test('malformed unrelated optional metadata blocks only redis setup, never DB-only reads or an existing redis role', () => {
  const dir = dbOnly();
  write(dir, '.env.objects.ports', 'garbage\n');
  write(dir, '.env.temporal.ports', 'TEMPORAL_PORT=1\n');
  for (const role of ['compose', 'postgres', 'migrate'])
    assert.ok(emit(dir, role).endsWith(`${SENTINEL} `), role);
  assert.throws(() => setupService(dir, 'redis', { port: '16379' }));
  for (const name of REDIS_FILES) assert.ok(!existsSync(join(dir, name)));
  rmSync(join(dir, '.env.objects.ports'));
  rmSync(join(dir, '.env.temporal.ports'));
  setupService(dir, 'redis', { port: '16379' });
  write(dir, '.env.objects.ports', 'garbage\n');
  assert.ok(emit(dir, 'redisPorts').endsWith(`${SENTINEL}\0`));
  assert.ok(emit(dir, 'redisProbe').endsWith(`${SENTINEL}\0`));
  assert.throws(() => emit(dir, 'redisPorts', { admit: true }));
});

test('setupService needs a valid base configuration, and redis files do not disturb base roles', () => {
  const empty = checkout();
  assert.throws(() => setupService(empty, 'redis', { port: '16379' }));
  assert.ok(!existsSync(join(empty, '.offscreen-dev-runtime')));
  const dir = checkout();
  setupHost(dir, options());
  setupService(dir, 'redis', { port: '16379' });
  assert.equal(initializeHostIdentity.length >= 1, true);
  assert.equal(readRole(dir, 'compose').POSTGRES_PORT, '15432');
});

test('tampered or unsafe redis ACL, loose redis role mode and mismatched credentials are refused without echoing values', () => {
  const make = () => {
    const dir = dbOnly();
    setupService(dir, 'redis', { port: '16379' });
    return dir;
  };
  const secretsOf = (dir) =>
    ['.env.redis.probe', '.env.redis.runtime'].map(
      (name) =>
        /([A-Za-z0-9_-]{43})/.exec(readFileSync(join(dir, name), 'utf8'))[1],
    );
  const refuse = (dir, role, pattern) => {
    try {
      emit(dir, role);
      assert.fail('expected refusal');
    } catch (error) {
      assert.match(error.message, pattern);
      for (const value of secretsOf(dir))
        assert.ok(!error.message.includes(value));
    }
  };
  let dir = make();
  chmodSync(aclPath(dir), 0o644);
  refuse(dir, 'redisProbe', /mode 0444/);
  dir = make();
  chmodSync(aclPath(dir), 0o600);
  refuse(dir, 'redisPorts', /mode 0444/);
  dir = make();
  chmodSync(aclPath(dir), 0o644);
  writeFileSync(
    aclPath(dir),
    readFileSync(aclPath(dir), 'utf8').replace('~*', '~cache:*'),
  );
  chmodSync(aclPath(dir), 0o444);
  refuse(dir, 'redisRuntime', /does not match/);
  dir = make();
  chmodSync(join(dir, '.offscreen-dev-runtime', 'redis'), 0o755);
  refuse(dir, 'redisProbe', /mode 0700/);
  dir = make();
  chmodSync(join(dir, '.env.redis.probe'), 0o644);
  assert.throws(() => emit(dir, 'redisProbe'), /0600|group or others/);
  dir = make();
  const [probe] = secretsOf(dir);
  const url = readRole(dir, 'redisRuntime').CACHE_REDIS_URL;
  rmSync(join(dir, '.env.redis.runtime'));
  write(
    dir,
    '.env.redis.runtime',
    `CACHE_REDIS_URL=${url.replace(/:[^:@]+@/, `:${probe}@`)}\n`,
  );
  refuse(dir, 'redisRuntime', /independent/);
  dir = make();
  rmSync(aclPath(dir));
  symlinkSync(join(dir, '.env.redis.ports'), aclPath(dir));
  refuse(dir, 'redisProbe', /regular file/);
  dir = make();
  const other = checkout();
  write(
    other,
    '.env.redis.ports',
    readFileSync(join(dir, '.env.redis.ports'), 'utf8'),
  );
  assert.throws(() => readRole(other, 'redisPorts'));
});

test('redis.conf holds exactly the tracked static settings and no credential', () => {
  assert.equal(
    readFileSync(new URL('./redis.conf', import.meta.url), 'utf8'),
    [
      'bind 0.0.0.0',
      'protected-mode yes',
      'port 6379',
      'maxmemory 32mb',
      'maxmemory-policy allkeys-lru',
      'save ""',
      'appendonly no',
      'aclfile /etc/offscreen/users.acl',
      '',
    ].join('\n'),
  );
});

const TEMPORAL_FILE = '.env.temporal.ports';

test('temporal setup writes only a private project-bound ports file with no secret material', () => {
  const dir = checkout();
  setupHost(dir, options());
  const project = setupService(dir, 'temporal', {
    port: '17233',
    uiPort: '18233',
  });
  assert.equal(project, projectName(dir));
  assert.equal(statSync(join(dir, TEMPORAL_FILE)).mode & 0o777, 0o600);
  assert.equal(
    readFileSync(join(dir, TEMPORAL_FILE), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nTEMPORAL_PORT=17233\nTEMPORAL_UI_PORT=18233\n`,
  );
  assert.ok(!existsSync(join(dir, '.offscreen-dev-runtime', 'redis')));
  assert.deepEqual(
    lines(dir, 'temporalPorts').map((entry) => entry.split('=')[0]),
    ['COMPOSE_PROJECT_NAME', 'TEMPORAL_PORT', 'TEMPORAL_UI_PORT'],
  );
  assert.ok(
    emit(dir, 'temporalPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  for (const role of ['api', 'web', 'compose', 'postgres', 'migrate'])
    for (const entry of lines(dir, role))
      assert.ok(!/TEMPORAL/.test(entry), `${role} ${entry}`);
});

test('temporal setup is exclusive and never overwrites or adopts an existing file', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  const before = readFileSync(join(dir, TEMPORAL_FILE), 'utf8');
  assert.throws(
    () => setupService(dir, 'temporal', { port: '17234', uiPort: '18234' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(dir, TEMPORAL_FILE), 'utf8'), before);
  const planted = dbOnly();
  write(planted, TEMPORAL_FILE, 'X=1\n');
  assert.throws(
    () => setupService(planted, 'temporal', { port: '17233', uiPort: '18233' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(planted, TEMPORAL_FILE), 'utf8'), 'X=1\n');
});

test('temporal ports must be two distinct canonical ports that avoid base and optional metadata', () => {
  const dir = dbOnly();
  const project = projectName(dir);
  const bad = [
    ['1023', '18233'],
    ['17233', '65536'],
    ['017233', '18233'],
    ['17233', ' 18233'],
    ['17233', '18233x'],
    ['', '18233'],
    ['17233', ''],
    [undefined, '18233'],
    ['17233', undefined],
    ['17233', '17233'],
    ['3100', '18233'],
    ['17233', '3101'],
    ['15432', '18233'],
  ];
  for (const [port, uiPort] of bad)
    assert.throws(
      () => setupService(dir, 'temporal', { port, uiPort }),
      undefined,
      `${port} ${uiPort}`,
    );
  write(
    dir,
    '.env.objects.ports',
    `COMPOSE_PROJECT_NAME=${project}\nOBJECT_STORAGE_PORT=18333\n`,
  );
  setupService(dbOnly(), 'redis', { port: '16379' });
  const withRedis = dbOnly();
  setupService(withRedis, 'redis', { port: '16379' });
  for (const [port, uiPort] of [
    ['18333', '18233'],
    ['17233', '18333'],
  ])
    assert.throws(
      () => setupService(dir, 'temporal', { port, uiPort }),
      /other optional/,
    );
  for (const [port, uiPort] of [
    ['16379', '18233'],
    ['17233', '16379'],
  ])
    assert.throws(
      () => setupService(withRedis, 'temporal', { port, uiPort }),
      /other optional/,
    );
  assert.ok(!existsSync(join(dir, TEMPORAL_FILE)));
  assert.ok(!existsSync(join(withRedis, TEMPORAL_FILE)));
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
});

test('redis setup and admission refuse a configured temporal port and vice versa, without self-collision', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  for (const taken of ['17233', '18233'])
    assert.throws(
      () => setupService(dir, 'redis', { port: taken }),
      /other optional/,
    );
  setupService(dir, 'redis', { port: '16379' });
  assert.ok(emit(dir, 'redisPorts', { admit: true }).endsWith(`${SENTINEL}\0`));
  assert.ok(
    emit(dir, 'temporalPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  // A later conflicting redis port file is caught at temporal admission.
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nREDIS_PORT=18233\n`,
  );
  assert.throws(
    () => emit(dir, 'temporalPorts', { admit: true }),
    /another optional port/,
  );
  assert.ok(emit(dir, 'temporalPorts').endsWith(`${SENTINEL}\0`));
});

test('temporal role validation refuses foreign project, equal or base-colliding ports and loose mode', () => {
  const dir = dbOnly();
  const project = projectName(dir);
  const body = (p, a, b) =>
    `COMPOSE_PROJECT_NAME=${p}\nTEMPORAL_PORT=${a}\nTEMPORAL_UI_PORT=${b}\n`;
  write(dir, TEMPORAL_FILE, body('offscreen-0000000000000000', 17233, 18233));
  assert.throws(() => readRole(dir, 'temporalPorts'), /does not match/);
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, body(project, 17233, 17233));
  assert.throws(() => readRole(dir, 'temporalPorts'), /must differ/);
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, body(project, 17233, 3100));
  assert.throws(() => readRole(dir, 'temporalPorts'), /base port/);
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, `${body(project, 17233, 18233)}EXTRA=1\n`);
  assert.throws(() => readRole(dir, 'temporalPorts'));
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, body(project, 17233, 18233));
  chmodSync(join(dir, TEMPORAL_FILE), 0o644);
  assert.throws(() => emit(dir, 'temporalPorts'), /0600|group or others/);
});

test('malformed unrelated optional metadata blocks only temporal setup, never DB-only reads', () => {
  const dir = dbOnly();
  write(dir, '.env.objects.ports', 'garbage\n');
  for (const role of ['compose', 'postgres', 'migrate'])
    assert.ok(emit(dir, role).endsWith(`${SENTINEL}\0`), role);
  assert.throws(() =>
    setupService(dir, 'temporal', { port: '17233', uiPort: '18233' }),
  );
  assert.ok(!existsSync(join(dir, TEMPORAL_FILE)));
});

const OBS_PORTS = '.env.observability.ports';
const OBS_ADMIN = '.env.observability.grafana';
const OBS_ROLES = [
  'observabilityPorts',
  'observabilityActivation',
  'observabilityClient',
];
const observability = { port: '14317', uiPort: '13300' };
const obsDir = (dir) => join(dir, '.offscreen-dev-runtime', 'observability');
function observed() {
  const dir = dbOnly();
  setupService(dir, 'observability', observability);
  return dir;
}

test('observability setup writes exact private ports, admin credential and identity', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'observability', observability);
  assert.equal(
    readFileSync(join(dir, OBS_PORTS), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nOTLP_PORT=14317\nGRAFANA_PORT=13300\n`,
  );
  const admin = readFileSync(join(dir, OBS_ADMIN), 'utf8');
  assert.match(
    admin,
    /^GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=[A-Za-z0-9_-]{43}\n$/,
  );
  const metrics = readFileSync(
    join(obsDir(dir), 'grafana-metrics-password'),
    'utf8',
  );
  assert.ok(!admin.includes(metrics));
  for (const name of [OBS_PORTS, OBS_ADMIN])
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
});

test('observability projections carry exactly their finite keys and no credential reaches any role', () => {
  const dir = checkout();
  setupHost(dir, options());
  setupService(dir, 'observability', observability);
  const project = projectName(dir);
  const structural = [
    `COMPOSE_PROJECT_NAME=${project}`,
    'OTLP_PORT=14317',
    'GRAFANA_PORT=13300',
    `OBS_UID=${process.getuid()}`,
    `OBS_GID=${process.getgid()}`,
  ];
  assert.deepEqual(lines(dir, 'observabilityPorts'), structural);
  assert.deepEqual(lines(dir, 'observabilityActivation'), structural);
  const real = realpathSync(obsDir(dir));
  assert.deepEqual(lines(dir, 'observabilityClient'), [
    'OTEL_SDK_DISABLED=false',
    'OTEL_EXPORTER_OTLP_ENDPOINT=https://127.0.0.1:14317',
    'DEPLOYMENT_ENVIRONMENT=development',
    `OTEL_EXPORTER_OTLP_CERTIFICATE=${join(real, 'ca.crt')}`,
    `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE=${join(real, 'client.crt')}`,
    `OTEL_EXPORTER_OTLP_CLIENT_KEY=${join(real, 'client.key')}`,
  ]);
  for (const role of [...ROLES])
    for (const entry of lines(dir, role))
      assert.ok(!/OTEL|OTLP|GRAFANA|GF_|OBS_/.test(entry), `${role} ${entry}`);
  for (const role of OBS_ROLES)
    assert.throws(() => emit(dir, role, { admit: true }), /no admit/, role);
  for (const role of ['observabilityActivation', 'observabilityClient'])
    assert.throws(() => readRole(dir, role), /unknown role/, role);
  assert.throws(() => emit(dir, 'observabilityGrafana'), /unknown role/);
});

test('observability ports must be distinct canonical ports clear of base and optional metadata', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  for (const [port, uiPort] of [
    ['1023', '13300'],
    ['14317', '65536'],
    ['014317', '13300'],
    ['14317', undefined],
    [undefined, '13300'],
    ['14317', '14317'],
    ['3100', '13300'],
    ['14317', '15432'],
    ['17233', '13300'],
    ['14317', '18233'],
  ])
    assert.throws(
      () => setupService(dir, 'observability', { port, uiPort }),
      undefined,
      `${port} ${uiPort}`,
    );
  assert.ok(!existsSync(join(dir, OBS_PORTS)));
  assert.ok(!existsSync(join(dir, OBS_ADMIN)));
  assert.ok(!existsSync(obsDir(dir)));
  setupService(dir, 'observability', observability);
  for (const taken of ['14317', '13300'])
    assert.throws(
      () => setupService(dir, 'redis', { port: taken }),
      /other optional/,
    );
});

test('observability setup refuses any partial state without writing', () => {
  for (const plant of [
    (dir) => write(dir, OBS_PORTS, 'X=1\n'),
    (dir) => write(dir, OBS_ADMIN, 'X=1\n'),
    (dir) => mkdirSync(obsDir(dir), { recursive: true, mode: 0o700 }),
  ]) {
    const dir = dbOnly();
    plant(dir);
    const present = () =>
      [join(dir, OBS_PORTS), join(dir, OBS_ADMIN), obsDir(dir)].map(existsSync);
    const before = present();
    assert.throws(
      () => setupService(dir, 'observability', observability),
      /already exists/,
    );
    assert.deepEqual(present(), before);
  }
});

test('structural projection survives broken activation inputs that activation and client refuse', () => {
  const refused = (dir) => {
    assert.ok(emit(dir, 'observabilityPorts').endsWith(`${SENTINEL}\0`));
    for (const role of ['observabilityActivation', 'observabilityClient'])
      assert.throws(
        () => emit(dir, role),
        (error) => !/[A-Za-z0-9_-]{43}/.test(error.message),
        role,
      );
  };
  const metrics = (dir) =>
    readFileSync(join(obsDir(dir), 'grafana-metrics-password'), 'utf8');
  for (const damage of [
    (dir) => rmSync(join(dir, OBS_ADMIN)),
    (dir) => write(dir, OBS_ADMIN, 'garbage\n'),
    (dir) =>
      write(
        dir,
        OBS_ADMIN,
        `GF_SECURITY_ADMIN_USER=root\nGF_SECURITY_ADMIN_PASSWORD=${'a'.repeat(43)}\n`,
      ),
    (dir) =>
      write(
        dir,
        OBS_ADMIN,
        'GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=has space\n',
      ),
    (dir) =>
      write(
        dir,
        OBS_ADMIN,
        `GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=${metrics(dir)}\n`,
      ),
    (dir) => rmSync(join(obsDir(dir), 'client.key')),
    // An unchanged certificate that fails validation, as an expired one would.
    (dir) => writeFileSync(join(obsDir(dir), 'server.crt'), 'garbage\n'),
    (dir) => write(dir, '.env.objects.ports', 'garbage\n'),
    (dir) =>
      write(
        dir,
        '.env.objects.ports',
        `COMPOSE_PROJECT_NAME=${projectName(dir)}\nOBJECT_STORAGE_PORT=13300\n`,
      ),
  ]) {
    const dir = observed();
    damage(dir);
    refused(dir);
  }
});

test('observability role refuses bad grammar or custody and never disturbs DB-only reads', () => {
  const dir = observed();
  const project = projectName(dir);
  const body = (p, a, b) =>
    `COMPOSE_PROJECT_NAME=${p}\nOTLP_PORT=${a}\nGRAFANA_PORT=${b}\n`;
  for (const bad of [
    body('offscreen-0000000000000000', 14317, 13300),
    body(project, 14317, 14317),
    body(project, 14317, 3100),
    body(project, 80, 13300),
    `${body(project, 14317, 13300)}EXTRA=1\n`,
  ]) {
    write(dir, OBS_PORTS, bad);
    for (const role of OBS_ROLES)
      assert.throws(() => emit(dir, role), undefined, `${role} ${bad}`);
    for (const role of ['compose', 'postgres', 'migrate'])
      assert.ok(emit(dir, role).endsWith(`${SENTINEL}\0`), role);
  }
  write(dir, OBS_PORTS, body(project, 14317, 13300));
  chmodSync(join(obsDir(dir), 'lock'), 0o644);
  assert.throws(() => emit(dir, 'observabilityPorts'), /lock/);
});

const PHOENIX_PORTS = '.env.phoenix.ports';
const PHOENIX_SECRETS = '.env.phoenix';

test('phoenix setup writes a project-bound ports file and private auth secrets', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'phoenix', { port: '16006' });
  assert.equal(project, projectName(dir));
  assert.equal(
    readFileSync(join(dir, PHOENIX_PORTS), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nPHOENIX_PORT=16006\n`,
  );
  const secrets = readFileSync(join(dir, PHOENIX_SECRETS), 'utf8');
  assert.match(
    secrets,
    /^PHOENIX_SECRET=[a-z0-9]{64}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=[A-Za-z0-9_-]{43}\n$/,
  );
  const signing = /PHOENIX_SECRET=([a-z0-9]+)/.exec(secrets)[1];
  const admin = /PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=([A-Za-z0-9_-]+)/.exec(
    secrets,
  )[1];
  assert.notEqual(signing, admin);
  for (const name of [PHOENIX_PORTS, PHOENIX_SECRETS])
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  assert.deepEqual(
    lines(dir, 'phoenixPorts').map((entry) => entry.split('=')[0]),
    ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
  );
  const emitted = lines(dir, 'phoenixPorts').join('\n');
  assert.ok(!emitted.includes(signing));
  assert.ok(!emitted.includes(admin));
  assert.ok(!/PHOENIX_SECRET|ADMIN_INITIAL/.test(emitted));
});

test('phoenix setup is exclusive and refuses any partial state', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  const portsBefore = readFileSync(join(dir, PHOENIX_PORTS), 'utf8');
  const secretsBefore = readFileSync(join(dir, PHOENIX_SECRETS), 'utf8');
  assert.throws(
    () => setupService(dir, 'phoenix', { port: '16007' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(dir, PHOENIX_PORTS), 'utf8'), portsBefore);
  assert.equal(readFileSync(join(dir, PHOENIX_SECRETS), 'utf8'), secretsBefore);
  for (const [planted, other] of [
    [PHOENIX_PORTS, PHOENIX_SECRETS],
    [PHOENIX_SECRETS, PHOENIX_PORTS],
  ]) {
    const fresh = dbOnly();
    write(fresh, planted, 'X=1\n');
    assert.throws(
      () => setupService(fresh, 'phoenix', { port: '16006' }),
      /already exists/,
    );
    assert.ok(!existsSync(join(fresh, other)), other);
  }
});

test('phoenix port grammar and collisions with base, optional metadata and worker health refuse before writing', () => {
  const dir = dbOnly();
  for (const bad of [
    '1023',
    '65536',
    '016006',
    ' 16006',
    '16006x',
    '',
    undefined,
    '3100',
    '3101',
    '15432',
  ]) {
    assert.throws(
      () => setupService(dir, 'phoenix', { port: bad }),
      undefined,
      String(bad),
    );
  }
  const project = projectName(dir);
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${project}\nREDIS_PORT=16379\n`,
  );
  assert.throws(
    () => setupService(dir, 'phoenix', { port: '16379' }),
    /other optional/,
  );
  assert.ok(!existsSync(join(dir, PHOENIX_PORTS)));
  assert.ok(!existsSync(join(dir, PHOENIX_SECRETS)));
  setupService(dir, 'phoenix', { port: '16006' });
  const withRedis = dbOnly();
  setupService(withRedis, 'redis', { port: '16380' });
  assert.throws(
    () => setupService(withRedis, 'phoenix', { port: '16380' }),
    /other optional/,
  );
  const playDir = checkout();
  setupHost(playDir, options('4110', '4111', '15452'));
  setupService(playDir, 'redis', { port: '16481' });
  setupService(playDir, 'temporal', { port: '17435', uiPort: '18435' });
  setupService(playDir, 'objects', { port: '18535' });
  setupPlay(playDir, '19634', 'scripted');
  assert.throws(
    () => setupService(playDir, 'phoenix', { port: '19634' }),
    /worker health/,
  );
  setupService(playDir, 'phoenix', { port: '16006' });
  assert.throws(() => setupPlay(playDir, '16006', 'scripted'), /other ports/);
});

test('phoenix admission and role validation refuse foreign, malformed or unsafe state without echoing secrets', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  assert.ok(
    emit(dir, 'phoenixPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  const project = projectName(dir);
  const portsBody = (p, portValue) =>
    `COMPOSE_PROJECT_NAME=${p}\nPHOENIX_PORT=${portValue}\n`;
  write(dir, PHOENIX_PORTS, portsBody('offscreen-0000000000000000', 16006));
  assert.throws(() => readRole(dir, 'phoenixPorts'), /does not match/);
  write(dir, PHOENIX_PORTS, portsBody(project, 3100));
  assert.throws(() => readRole(dir, 'phoenixPorts'), /base port/);
  write(dir, PHOENIX_PORTS, portsBody(project, 16006));
  const secrets = readFileSync(join(dir, PHOENIX_SECRETS), 'utf8');
  const signing = /PHOENIX_SECRET=([a-z0-9]+)/.exec(secrets)[1];
  const refuseEmit = (pattern) => {
    assert.throws(() => emit(dir, 'phoenixPorts', { admit: true }), pattern);
    assert.throws(
      () => emit(dir, 'phoenixPorts', { admit: true }),
      (error) => !error.message.includes(signing),
    );
  };
  write(
    dir,
    PHOENIX_SECRETS,
    'PHOENIX_SECRET=short\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n',
  );
  refuseEmit(/malformed/);
  write(
    dir,
    PHOENIX_SECRETS,
    `PHOENIX_SECRET=${'a'.repeat(32)}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=short\n`,
  );
  refuseEmit(/malformed/);
  const duplicate = `${'a'.repeat(42)}1`;
  write(
    dir,
    PHOENIX_SECRETS,
    `PHOENIX_SECRET=${duplicate}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=${duplicate}\n`,
  );
  refuseEmit(/independent/);
  write(dir, PHOENIX_PORTS, portsBody(project, 16006));
  write(dir, PHOENIX_SECRETS, secrets);
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${project}\nREDIS_PORT=16006\n`,
  );
  refuseEmit(/another optional port/);
  write(dir, PHOENIX_PORTS, portsBody(project, 16006));
  chmodSync(join(dir, PHOENIX_PORTS), 0o644);
  assert.throws(() => emit(dir, 'phoenixPorts'), /0600|group or others/);
  const linked = dbOnly();
  setupService(linked, 'phoenix', { port: '16007' });
  rmSync(join(linked, PHOENIX_PORTS));
  symlinkSync(join(dir, PHOENIX_PORTS), join(linked, PHOENIX_PORTS));
  assert.throws(() => readRole(linked, 'phoenixPorts'), /regular file/);
});

const PHOENIX_INGEST = '.env.phoenix.ingest';

function withPhoenixPort(value, body) {
  process.env.PHOENIX_PORT = value;
  try {
    body();
  } finally {
    delete process.env.PHOENIX_PORT;
  }
}

test('agent tracing ingest emits only AGENT_TRACING_API_KEY and never through the worker role', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  const key = 'a'.repeat(43);
  write(dir, PHOENIX_INGEST, `PHOENIX_API_KEY=${key}\n`);
  chmodSync(join(dir, PHOENIX_INGEST), 0o600);
  // The port is the caller's, even when the file says something else by now.
  withPhoenixPort('16999', () =>
    assert.deepEqual(lines(dir, 'agentTracingClient'), [
      'AGENT_TRACING_ENDPOINT=http://127.0.0.1:16999/v1/traces',
      `AGENT_TRACING_API_KEY=${key}`,
    ]),
  );
  assert.throws(() => lines(dir, 'agentTracingClient'), /PHOENIX_PORT/);
  assert.throws(() => lines(dir, 'worker'), /readable regular file/);
});

test('agent tracing ingest refuses malformed, duplicate, symlink or unsafe files without echoing the key', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  const key = 'b'.repeat(43);
  const refuse = (body, pattern) => {
    write(dir, PHOENIX_INGEST, body);
    chmodSync(join(dir, PHOENIX_INGEST), 0o600);
    withPhoenixPort('16006', () =>
      assert.throws(
        () => emit(dir, 'agentTracingClient'),
        (error) => pattern.test(error.message) && !error.message.includes(key),
      ),
    );
  };
  refuse('PHOENIX_API_KEY=\n', /malformed|must not be empty/);
  refuse(`PHOENIX_API_KEY=${'x'.repeat(513)}\n`, /malformed/);
  refuse('PHOENIX_API_KEY=has space\n', /literal/);
  refuse(`PHOENIX_API_KEY=${key}\nEXTRA=1\n`, /literal|expected keys/);
  refuse(`PHOENIX_API_KEY=${key}\nPHOENIX_API_KEY=other\n`, /repeat/);
  chmodSync(join(dir, PHOENIX_INGEST), 0o644);
  withPhoenixPort('16006', () =>
    assert.throws(
      () => emit(dir, 'agentTracingClient'),
      /0600|group or others/,
    ),
  );
  const linked = dbOnly();
  setupService(linked, 'phoenix', { port: '16007' });
  write(linked, PHOENIX_INGEST, `PHOENIX_API_KEY=${key}\n`);
  chmodSync(join(linked, PHOENIX_INGEST), 0o600);
  rmSync(join(dir, PHOENIX_INGEST));
  symlinkSync(join(linked, PHOENIX_INGEST), join(dir, PHOENIX_INGEST));
  withPhoenixPort('16006', () =>
    assert.throws(() => emit(dir, 'agentTracingClient'), /regular file/),
  );
});

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const PLAY_ROUTE_FILE = '.env.play.route.json';
const PLAY_AUTHORIZATION_FILE = '.env.play.authorization.json';
const PLAY_PROVIDER_FILE = '.env.play.provider';
const FAKE_MODELS_API_KEY = 'OFFSCREEN_DEV_MODELS_API_KEY_SENTINEL';

function emitEnv(dir, role) {
  const parts = emit(dir, role).split('\0');
  parts.pop();
  assert.equal(parts.pop(), SENTINEL);
  return Object.fromEntries(
    parts.map((entry) => {
      const index = entry.indexOf('=');
      return [entry.slice(0, index), entry.slice(index + 1)];
    }),
  );
}

function liveRoute(overrides = {}) {
  return {
    transport: 'live',
    routeId: 'live-test',
    routeVersion: '1',
    providerId: 'openai',
    modelId: 'openai/gpt-4o-mini',
    issuer: 'dev',
    billingNamespace: 'dev',
    endpoint: OPENROUTER_ENDPOINT,
    priceVersion: 'dev-1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxInputTokensPerStep: 128_000,
    maxPhysicalDispatches: 1,
    maxOutputTokensPerStep: 8192,
    capMicrousd: {
      initialization: '300000',
      opening: '250000',
      continuation: '200000',
    },
    ...overrides,
  };
}

function liveAuthorization(route = liveRoute()) {
  const priceDigest = 'c'.repeat(64);
  const dispatchCap = route.maxPhysicalDispatches ?? 16;
  const phase = (capMicrousd) => ({
    capMicrousd,
    maxPhysicalDispatches: dispatchCap,
  });
  return {
    sponsorship: {
      actorId: 'dev-player',
      accountId: '00000000-0000-4000-8000-000000000099',
      laneId: '00000000-0000-4000-8000-000000000088',
      routeId: route.routeId,
      routeVersion: route.routeVersion,
      priceDigest,
      expiresAt: '2030-01-01T00:00:00.000Z',
    },
    spendingPermission: {
      permissionId: '00000000-0000-4000-8000-000000000077',
      missionKind: 'begin',
      selectionDigest: 'd'.repeat(64),
      expiresAt: '2030-01-01T00:00:00.000Z',
      phaseMaxima: {
        initialization: phase(route.capMicrousd.initialization),
        opening: phase(route.capMicrousd.opening),
        continuation: phase(route.capMicrousd.continuation),
      },
    },
  };
}

function playCheckout(transport, extras = {}) {
  const dir = checkout();
  setupHost(dir, options('4100', '4101', '15450'));
  setupService(dir, 'redis', { port: '16479' });
  setupService(dir, 'temporal', { port: '17433', uiPort: '18433' });
  setupService(dir, 'objects', { port: '18533' });
  setupPlay(dir, '19533', transport);
  if (transport === 'live') {
    const route = liveRoute(extras.route);
    write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(route)}\n`);
    write(
      dir,
      PLAY_AUTHORIZATION_FILE,
      `${JSON.stringify(liveAuthorization(route))}\n`,
    );
    write(
      dir,
      PLAY_PROVIDER_FILE,
      `MODELS_API_KEY=${extras.apiKey ?? FAKE_MODELS_API_KEY}\n`,
    );
  }
  if (extras.funding)
    write(
      dir,
      '.env.play.funding',
      `FUNDING_LANE_ID=${extras.funding.laneId}\nFUNDED_ACCOUNT_IDS=${extras.funding.accountIds.join(',')}\n`,
    );
  return dir;
}

const addLine = (dir, name, line) =>
  write(dir, name, `${readFileSync(join(dir, name), 'utf8')}${line}\n`);

test('the inspection opt-in lines are accepted and reach only their own role', () => {
  const dir = playCheckout('scripted');
  assert.ok(!('DEV_INSPECTORS' in emitEnv(dir, 'api')));
  assert.ok(!('OFFSCREEN_DEV_WORKBENCH' in emitEnv(dir, 'web')));

  addLine(dir, '.env.api', 'DEV_INSPECTORS=user-one,user-two');
  addLine(dir, '.env.web', 'OFFSCREEN_DEV_WORKBENCH=1');
  const api = emitEnv(dir, 'api');
  assert.equal(api.DEV_INSPECTORS, 'user-one,user-two');
  assert.equal(api.OFFSCREEN_DEPLOYMENT, 'development-poc');
  assert.equal(emitEnv(dir, 'web').OFFSCREEN_DEV_WORKBENCH, '1');
  for (const role of ['api', 'web', 'worker', 'migrate']) {
    const env = emitEnv(dir, role);
    assert.ok(!('PREVIEW_REDIS_URL' in env), role);
    assert.ok(!('PREVIEW_SUBSCRIBER_REDIS_URL' in env), role);
    assert.equal('DEV_INSPECTORS' in env, role === 'api', role);
    assert.equal('OFFSCREEN_DEV_WORKBENCH' in env, role === 'web', role);
  }
});

test('an unknown, repeated or invalid opt-in line is refused without its value', () => {
  const dir = playCheckout('scripted');
  for (const [role, line, why] of [
    ['web', 'OFFSCREEN_DEV_WORKBENCH=0', /must be 1/],
    ['web', 'OFFSCREEN_DEV_WORKBENCH=true', /must be 1/],
    ['web', 'OFFSCREEN_DEV_WORKBENCH=', /must not be empty/],
    ['web', 'DEV_INSPECTORS=secret-id', /expected keys/],
    [
      'web',
      'OFFSCREEN_DEV_WORKBENCH=1\nOFFSCREEN_DEV_WORKBENCH=1',
      /repeat a key/,
    ],
    ['api', 'DEV_INSPECTORS=', /must not be empty/],
    ['api', 'DEV_INSPECTORS=secret-id,', /comma-separated/],
    ['api', 'DEV_INSPECTORS=secret-id,,other', /comma-separated/],
    ['api', `DEV_INSPECTORS=${'x'.repeat(257)}`, /comma-separated/],
    ['api', 'DEV_INSPECTORS=secret-id, other', /literal KEY=value/],
    ['api', 'DEV_INSPECTORS=a\nDEV_INSPECTORS=b', /repeat a key/],
    ['api', 'PREVIEW_SUBSCRIBER_REDIS_URL=secret-id', /expected keys/],
    ['api', 'OFFSCREEN_DEV_WORKBENCH=1', /expected keys/],
  ]) {
    const name = `.env.${role}`;
    const original = readFileSync(join(dir, name), 'utf8');
    addLine(dir, name, line);
    assert.throws(
      () => emit(dir, role),
      (error) =>
        why.test(error.message) && !error.message.includes('secret-id'),
      line,
    );
    write(dir, name, original);
  }
});

test('an inspector list is refused until story play is configured', () => {
  const dir = checkout();
  setupHost(dir, options('4300', '4301', '15460'));
  addLine(dir, '.env.api', 'DEV_INSPECTORS=user-one');
  assert.throws(() => emit(dir, 'api'), /needs story play/);
});

const CONFIG_CLI = fileURLToPath(new URL('./config.mjs', import.meta.url));

function configCli(dir, ...args) {
  return spawnSync(process.execPath, [CONFIG_CLI, ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
}

test('scripted story play keeps the tracked synthetic route and script module', () => {
  const dir = playCheckout('scripted');
  const scripted = JSON.parse(
    readFileSync(new URL('./scripted-route.json', import.meta.url), 'utf8'),
  );
  const api = emitEnv(dir, 'api');
  const worker = emitEnv(dir, 'worker');
  assert.equal(api.MODELS_TRANSPORT, 'scripted');
  assert.equal(worker.MODELS_TRANSPORT, 'scripted');
  assert.equal(api.WRITER_ROUTE, JSON.stringify(scripted));
  assert.equal(worker.WRITER_ROUTE, api.WRITER_ROUTE);
  assert.match(worker.MODELS_SCRIPT_MODULE, /scripted-model\.mjs$/);
  assert.ok(!('MODELS_API_KEY' in api));
  assert.ok(!('MODELS_API_KEY' in worker));
  assert.ok(!('MODELS_SCRIPT_MODULE' in api));
});

test('readPlayProviderKey accepts exactly the private provider key set in live mode', () => {
  const dir = playCheckout('live');
  assert.equal(readPlayProviderKey(dir), FAKE_MODELS_API_KEY);
  assert.throws(
    () => readPlayProviderKey(playCheckout('scripted')),
    /MODELS_TRANSPORT=live/,
  );
  write(
    dir,
    PLAY_PROVIDER_FILE,
    `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\nEXTRA=1\n`,
  );
  assert.throws(() => readPlayProviderKey(dir), /expected keys/);
});

test('live API and Worker share route and mode; only the Worker receives the API key', () => {
  const dir = playCheckout('live');
  const api = emitEnv(dir, 'api');
  const worker = emitEnv(dir, 'worker');
  const route = liveRoute();
  assert.equal(api.MODELS_TRANSPORT, 'live');
  assert.equal(worker.MODELS_TRANSPORT, 'live');
  assert.equal(api.WRITER_ROUTE, JSON.stringify(route));
  assert.equal(worker.WRITER_ROUTE, api.WRITER_ROUTE);
  assert.equal(api.STORY_LIVE_AUTHORIZATION, worker.STORY_LIVE_AUTHORIZATION);
  assert.equal(worker.MODELS_API_KEY, FAKE_MODELS_API_KEY);
  assert.ok(!('MODELS_API_KEY' in api));
  assert.ok(!('MODELS_SCRIPT_MODULE' in worker));
  for (const role of ['web', 'migrate']) {
    const env = emitEnv(dir, role);
    assert.ok(!('MODELS_API_KEY' in env), role);
    assert.ok(!('MODELS_SCRIPT_MODULE' in env), role);
  }
});

test('invalid live configuration and live mode with synthetic funding refuse', () => {
  const missingMode = checkout();
  setupHost(missingMode, options('4200', '4201', '15451'));
  setupService(missingMode, 'redis', { port: '16480' });
  setupService(missingMode, 'temporal', { port: '17434', uiPort: '18434' });
  setupService(missingMode, 'objects', { port: '18534' });
  write(
    missingMode,
    '.env.play',
    'WORKER_HEALTH_PORT=19633\nPAYLOAD_CODEC_KEY=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\nSTORY_QUOTE_KEY=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n',
  );
  assert.throws(() => readPlayMode(missingMode), /expected keys/);

  const dir = playCheckout('live');
  rmSync(join(dir, PLAY_ROUTE_FILE));
  assert.throws(() => emit(dir, 'worker'), /readable private JSON/);
  rmSync(join(dir, PLAY_PROVIDER_FILE));
  rmSync(join(dir, PLAY_AUTHORIZATION_FILE));
  write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(liveRoute())}\n`);
  write(dir, PLAY_PROVIDER_FILE, `MODELS_API_KEY=${FAKE_MODELS_API_KEY}\n`);
  const withoutAuth = emitEnv(dir, 'worker');
  assert.ok(!('STORY_LIVE_AUTHORIZATION' in withoutAuth));
  write(
    dir,
    PLAY_ROUTE_FILE,
    `${JSON.stringify(liveRoute({ endpoint: 'https://models.e2e.invalid/v1/chat/completions' }))}\n`,
  );
  assert.throws(() => emit(dir, 'api'), /OpenRouter/);
  write(dir, PLAY_ROUTE_FILE, `${JSON.stringify(liveRoute())}\n`);
  write(
    dir,
    PLAY_AUTHORIZATION_FILE,
    `${JSON.stringify(liveAuthorization())}\n`,
  );
  chmodSync(join(dir, PLAY_PROVIDER_FILE), 0o644);
  assert.throws(() => emit(dir, 'worker'), /0600|group or others/);

  const funded = playCheckout('live', {
    funding: { laneId: 'lane-1', accountIds: ['acct-1'] },
  });
  assert.throws(() => emit(funded, 'api'), /synthetic funding metadata/);
});

test('scripted mode refuses live authorization metadata', () => {
  const dir = playCheckout('scripted');
  write(
    dir,
    PLAY_AUTHORIZATION_FILE,
    `${JSON.stringify(liveAuthorization())}\n`,
  );
  assert.throws(() => emit(dir, 'api'), /not permitted in scripted mode/);
});

test('launch mode assertion refuses the wrong command before application startup', () => {
  const scripted = playCheckout('scripted');
  assert.equal(configCli(scripted, 'assert-play-mode', 'scripted').status, 0);
  assert.match(
    configCli(scripted, 'assert-play-mode', 'live').stderr,
    /configured story play mode is scripted, not live/,
  );
  const live = playCheckout('live');
  assert.throws(
    () => assertScriptedPlayFunding(live),
    /synthetic funding is not available in live mode/,
  );
});

test('setup-play validates an existing mode and never overwrites keys', () => {
  const dir = playCheckout('scripted');
  const before = readFileSync(join(dir, '.env.play'), 'utf8');
  assert.equal(configCli(dir, 'setup-play', '19533', 'scripted').status, 0);
  assert.equal(readFileSync(join(dir, '.env.play'), 'utf8'), before);
  assert.notEqual(configCli(dir, 'setup-play', '19533', 'live').status, 0);
});

/* ---------- Local Admin access (`pnpm dev:admin`) ---------- */

const ADMIN_USER = 'k3Jd9QmZ2xLr7TnB4vWc8HsY1pFa6GeU';
const NOW = new Date('2026-12-08T10:00:00.000Z');
const WEEK_LATER = '2026-12-15T10:00:00.000Z';

function adminCheckout() {
  const dir = checkout();
  setupHost(dir, options('4300', '4301', '15461'));
  return dir;
}

/** Stands in for `localDatabase`: one signed-up user and a role that may or may not exist. */
function fakeDatabase({ roleExists = false, userId = ADMIN_USER, fail } = {}) {
  const database = {
    calls: [],
    roleExists,
    passwords: [],
    async checkMigrated() {},
    findUserIdByEmail: async () => userId,
    adminRoleExists: async () => database.roleExists,
    async createAdminRole(password) {
      database.calls.push('create');
      database.passwords.push(password);
      database.roleExists = true;
    },
    async checkAdminLogin(url) {
      database.calls.push(`login ${new URL(url).username}`);
      if (fail) throw new Error('rights differ');
    },
  };
  return database;
}

const adminFiles = (dir) =>
  readdirSync(dir)
    .filter((name) => name.startsWith('.env.admin'))
    .sort();

test('first admin setup creates the role, checks the login, then writes one private profile', async () => {
  const dir = adminCheckout();
  const database = fakeDatabase();
  const result = await setupAdmin(dir, 'a@example.test', database, NOW);
  assert.deepEqual(result, { renewed: false, expiresAt: WEEK_LATER });
  assert.deepEqual(database.calls, ['create', 'login game_admin_allowance']);
  assert.deepEqual(adminFiles(dir), ['.env.admin']);
  assert.equal(statSync(join(dir, '.env.admin')).mode & 0o777, 0o600);
  const profile = readAdminProfile(dir, 'active');
  assert.equal(profile.userId, ADMIN_USER);
  assert.equal(
    profile.databaseUrl,
    adminDatabaseUrl(dir, database.passwords[0]),
  );
  assert.match(
    profile.databaseUrl,
    /^postgresql:\/\/game_admin_allowance:[A-Za-z0-9_-]{43}@127\.0\.0\.1:15461\/game$/,
  );
});

test('renewal, disable and re-enable keep the user, designation and password', async () => {
  const dir = adminCheckout();
  const database = fakeDatabase();
  await setupAdmin(dir, 'a@example.test', database, NOW);
  const first = readAdminProfile(dir, 'active');

  const later = new Date('2026-12-10T10:00:00.000Z');
  const renewed = await setupAdmin(dir, 'a@example.test', database, later);
  assert.deepEqual(renewed, {
    renewed: true,
    expiresAt: '2026-12-17T10:00:00.000Z',
  });
  assert.deepEqual(readAdminProfile(dir, 'active'), {
    ...first,
    expiresAt: renewed.expiresAt,
  });

  disableAdmin(dir);
  assert.deepEqual(adminFiles(dir), ['.env.admin.disabled']);
  assert.equal(statSync(join(dir, '.env.admin.disabled')).mode & 0o777, 0o600);
  disableAdmin(dir);
  assert.deepEqual(adminFiles(dir), ['.env.admin.disabled']);
  assert.throws(() => emit(dir, 'admin'), /not active/);

  await setupAdmin(dir, 'a@example.test', database, NOW);
  assert.deepEqual(adminFiles(dir), ['.env.admin']);
  assert.deepEqual(readAdminProfile(dir, 'active'), first);
  assert.equal(database.passwords.length, 1);
});

test('admin setup changes nothing for another user, a lost or unknown role, or a failed check', async () => {
  const dir = adminCheckout();
  assert.throws(() => disableAdmin(dir), /never set up/);
  for (const [database, message] of [
    [fakeDatabase({ userId: null }), /sign up first/],
    [fakeDatabase({ userId: 'has space' }), /cannot be written/],
    [fakeDatabase({ roleExists: true }), /no Admin profile for it/],
    [fakeDatabase({ fail: true }), /rights differ/],
  ]) {
    await assert.rejects(setupAdmin(dir, 'a@example.test', database), message);
    assert.deepEqual(adminFiles(dir), []);
  }

  await setupAdmin(dir, 'a@example.test', fakeDatabase(), NOW);
  const before = readFileSync(join(dir, '.env.admin'), 'utf8');
  for (const [database, message] of [
    [fakeDatabase({ roleExists: true, userId: 'other-user' }), /another user/],
    [fakeDatabase({ roleExists: false }), /role does not/],
    [fakeDatabase({ roleExists: true, fail: true }), /rights differ/],
  ]) {
    await assert.rejects(setupAdmin(dir, 'a@example.test', database), message);
    assert.equal(readFileSync(join(dir, '.env.admin'), 'utf8'), before);
    assert.ok(!database.calls.includes('create'));
    assert.deepEqual(adminFiles(dir), ['.env.admin']);
  }
});

/** A valid profile with one line replaced, written over `.env.admin`. */
function withAdminLine(dir, key, value) {
  const text = readFileSync(join(dir, '.env.admin'), 'utf8');
  write(
    dir,
    '.env.admin',
    text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`),
  );
}

function configuredAdmin() {
  const dir = adminCheckout();
  createAdminProfile(dir, {
    userId: ADMIN_USER,
    designationId: '5a0f7c1e-2b3d-4c5e-8f90-1a2b3c4d5e6f',
    expiresAt: WEEK_LATER,
    databaseUrl: adminDatabaseUrl(dir, 'p'.repeat(43)),
  });
  return dir;
}

const BAD_ADMIN_LINES = [
  ['ADMIN_PROJECT', `offscreen-${'0'.repeat(16)}`],
  ['ADMIN_USER_ID', 'a$b'],
  ['ADMIN_USER_ID', 'u'.repeat(257)],
  ['ADMIN_DESIGNATION_ID', '5A0F7C1E-2B3D-4C5E-8F90-1A2B3C4D5E6F'],
  ['ADMIN_EXPIRES_AT', '2026-02-30T10:00:00Z'],
  ['ADMIN_EXPIRES_AT', '2026-12-15T10:00:00+02:00'],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_runtime:${'p'.repeat(43)}@127.0.0.1:15461/game`,
  ],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_admin_allowance:${'p'.repeat(43)}@127.0.0.1:15462/game`,
  ],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_admin_allowance:${'p'.repeat(43)}@127.0.0.1:15461/game?host=elsewhere`,
  ],
];

test('emit admin gives only the Admin database URL; no other role ever gets it', () => {
  const dir = configuredAdmin();
  assert.deepEqual(emitEnv(dir, 'admin'), {
    ADMIN_DATABASE_URL: adminDatabaseUrl(dir, 'p'.repeat(43)),
  });
  for (const role of ['compose', 'postgres', 'api', 'migrate', 'web'])
    assert.ok(!emit(dir, role).includes('game_admin_allowance'), role);
  assert.throws(() => emit(dir, 'admin', { admit: true }), /no admit/);
});

test('a malformed, loose, linked, doubled or foreign admin profile is refused without its values', () => {
  const refuses = (dir) =>
    assert.throws(
      () => emit(dir, 'admin'),
      (error) => !error.message.includes('ppppp'),
    );

  for (const [key, value] of BAD_ADMIN_LINES) {
    const dir = configuredAdmin();
    withAdminLine(dir, key, value);
    refuses(dir);
  }
  const extraKey = configuredAdmin();
  const text = readFileSync(join(extraKey, '.env.admin'), 'utf8');
  write(extraKey, '.env.admin', `${text}ADMIN_EXTRA=1\n`);
  refuses(extraKey);

  for (const mode of [0o400, 0o640]) {
    const loose = configuredAdmin();
    chmodSync(join(loose, '.env.admin'), mode);
    refuses(loose);
  }

  const linked = configuredAdmin();
  const elsewhere = configuredAdmin();
  rmSync(join(linked, '.env.admin'));
  symlinkSync(join(elsewhere, '.env.admin'), join(linked, '.env.admin'));
  refuses(linked);

  const doubled = configuredAdmin();
  write(doubled, '.env.admin.disabled', 'x\n');
  assert.throws(() => findAdminProfile(doubled), /both exist/);
  assert.throws(() => disableAdmin(doubled), /both exist/);
  refuses(doubled);
});

const SERVER_PARSER = new URL(
  '../../packages/domain/admin/dist/src/local-profile.js',
  import.meta.url,
);

test(
  'the API profile reader accepts what setup writes and refuses what the launcher refuses',
  { skip: !existsSync(SERVER_PARSER) && '@offscreen/admin is not built' },
  async () => {
    const { readLocalAdminProfile } = await import(SERVER_PARSER);
    const dir = configuredAdmin();
    const expected = {
      environment: projectName(dir),
      cookiePrefix: projectName(dir),
      runtimeDatabaseUrl: readRole(dir, 'api').DATABASE_URL,
    };
    const path = join(dir, '.env.admin');
    const server = readLocalAdminProfile(path, expected);
    assert.equal(server.userId, ADMIN_USER);
    assert.equal(server.expiresAt, WEEK_LATER);
    assert.equal(server.databaseUrl, emitEnv(dir, 'admin').ADMIN_DATABASE_URL);

    const valid = readFileSync(path, 'utf8');
    for (const [key, value] of BAD_ADMIN_LINES) {
      write(dir, '.env.admin', valid);
      withAdminLine(dir, key, value);
      assert.throws(() => readLocalAdminProfile(path, expected), `${key}`);
    }
  },
);

test('role creation sends the password only on stdin and enables login last', async () => {
  const dir = adminCheckout();
  const runs = [];
  const password = 'p'.repeat(43);
  await localDatabase(dir, {
    psql: (args, input) => runs.push({ args, input }),
  }).createAdminRole(password);

  assert.equal(runs.length, 3);
  const [create, setPassword, enable] = runs;
  assert.match(
    create.input,
    /^BEGIN;\nCREATE ROLE game_admin_allowance NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;\n/,
  );
  assert.ok(
    create.input.includes(
      readFileSync(
        new URL('./admin-allowance-grants.sql', import.meta.url),
        'utf8',
      ),
    ),
  );
  assert.match(create.input, /\nCOMMIT;\n$/);
  assert.deepEqual(setPassword.args, ['-c', '\\password game_admin_allowance']);
  assert.equal(setPassword.input, `${password}\n${password}\n`);
  assert.equal(enable.input, 'ALTER ROLE game_admin_allowance LOGIN;\n');
  assert.ok(!JSON.stringify(runs.map((run) => run.args)).includes(password));
});

test('setup refuses an admin login with anything missing or extra', async () => {
  const dir = adminCheckout();
  const check = (difference) =>
    localDatabase(dir, {
      connect: async () => ({
        query: async () => ({ rows: [] }),
        end: async () => {},
      }),
      compareRights: async () => difference,
    }).checkAdminLogin(adminDatabaseUrl(dir, 'p'.repeat(43)));
  await check({ unexpected: [], missing: [] });
  await assert.rejects(
    check({ unexpected: ['role membership'], missing: [] }),
    /unexpected: \[role membership\]/,
  );
  await assert.rejects(
    check({ unexpected: [], missing: ['schema public USAGE'] }),
    /missing: \[schema public USAGE\]/,
  );
});

test('setup stops on any problem with the ordinary API login', async () => {
  const dir = adminCheckout();
  const check = (problems) =>
    localDatabase(dir, {
      findRuntimeProblems: async () => problems,
    }).checkMigrated();
  await check([]);
  await assert.rejects(
    check(['public.usage_admin_action can be written']),
    /not as expected: public\.usage_admin_action can be written/,
  );
});

test('setup never prints database errors, only their code', () => {
  const query = new Error('Failed query: select ... params: a@example.test', {
    cause: Object.assign(new Error('permission denied'), { code: '42501' }),
  });
  assert.equal(
    safeMessage(query),
    'a database, file or process step failed (42501)',
  );
  assert.equal(safeMessage(new Error('sign up first')), 'sign up first');
});
