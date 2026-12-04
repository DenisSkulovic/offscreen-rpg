import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  emit,
  initializeHostIdentity,
  projectName,
  readRole,
  SENTINEL,
  setup,
  setupHost,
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
