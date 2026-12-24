// Specification tests of the development configuration: setup, the base roles, emission, the literal grammar and the host identity.
import { before, test } from 'node:test';
import {
  chmodSync,
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { setup, setupHost } from '../config/host.mjs';
import { identityPaths } from '../host-identity.mjs';
import { readRole } from '../config/role.mjs';
import { projectName } from '../config/checkout.mjs';
import { ROLES, checkout, options, write } from './config.fixture.mjs';

let root;

before(() => {
  root = checkout();
  setupHost(root, options());
});

const FILES = ROLES.map((role) => `.env.${role}`);

const snapshot = (root) =>
  Object.fromEntries(
    FILES.map((name) => [name, readFileSync(join(root, name), 'utf8')]),
  );

test('DEV-7 setup writes five private files and a host identity derived from the canonical checkout', () => {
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

test('DEV-7 setup refuses to overwrite, adopt or accept bad input', () => {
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
