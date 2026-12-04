import assert from 'node:assert/strict';
import {
  chmodSync,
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
  API_PORT,
  emit,
  projectName,
  readRole,
  SENTINEL,
  setup,
} from './config.mjs';

const roots = [];
function checkout() {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-dev-config-'));
  roots.push(root);
  return root;
}
after(() =>
  roots.forEach((root) => rmSync(root, { recursive: true, force: true })),
);

let root;
before(() => {
  root = checkout();
  setup(root, {
    context: 'desktop-linux',
    webPort: '3100',
    postgresPort: '15432',
  });
});

test('setup writes five private files derived from the canonical checkout', () => {
  for (const name of [
    '.env.compose',
    '.env.postgres',
    '.env.api',
    '.env.migrate',
    '.env.web',
  ]) {
    assert.equal(statSync(join(root, name)).mode & 0o777, 0o600, name);
  }
  const compose = readRole(root, 'compose');
  assert.equal(compose.COMPOSE_PROJECT_NAME, projectName(root));
  assert.match(compose.COMPOSE_PROJECT_NAME, /^offscreen-[0-9a-f]{16}$/);
  assert.equal(compose.POSTGRES_PORT, '15432');
  assert.notEqual(projectName(root), projectName(checkout()));
});

test('each role receives only its own variables', () => {
  assert.deepEqual(Object.keys(readRole(root, 'web')).sort(), [
    'API_INTERNAL_URL',
    'PORT',
  ]);
  assert.equal(
    readRole(root, 'web').API_INTERNAL_URL,
    `http://127.0.0.1:${API_PORT}`,
  );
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

test('emit is NUL-delimited and ends with the success sentinel', () => {
  const parts = emit(root, 'web').split('\0');
  assert.equal(parts.pop(), '');
  assert.equal(parts.pop(), SENTINEL);
  assert.deepEqual(parts.map((entry) => entry.split('=')[0]).sort(), [
    'API_INTERNAL_URL',
    'PORT',
  ]);
});

test('setup refuses to overwrite, adopt or accept bad input', () => {
  const before = readFileSync(join(root, '.env.api'), 'utf8');
  assert.throws(
    () => setup(root, { context: 'x', webPort: '3100', postgresPort: '15432' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(root, '.env.api'), 'utf8'), before);
  const fresh = checkout();
  for (const bad of [
    { context: '', webPort: '3100', postgresPort: '15432' },
    { context: 'a b', webPort: '3100', postgresPort: '15432' },
    { context: 'x', webPort: '0', postgresPort: '15432' },
    { context: 'x', webPort: '70000', postgresPort: '15432' },
    { context: 'x', webPort: '3100', postgresPort: '3100' },
    { context: 'x', webPort: String(API_PORT), postgresPort: '15432' },
    { context: 'x', webPort: '3100x', postgresPort: '15432' },
  ]) {
    assert.throws(() => setup(fresh, bad), undefined, JSON.stringify(bad));
  }
});

test('a copied configuration, loose mode, unknown key and symlink are refused without echoing values', () => {
  const copy = checkout();
  for (const name of [
    '.env.compose',
    '.env.postgres',
    '.env.api',
    '.env.migrate',
    '.env.web',
  ]) {
    writeFileSync(join(copy, name), readFileSync(join(root, name)), {
      mode: 0o600,
    });
  }
  assert.throws(() => readRole(copy, 'web'), /another checkout/);

  const loose = checkout();
  setup(loose, { context: 'ctx', webPort: '3200', postgresPort: '15433' });
  chmodSync(join(loose, '.env.web'), 0o644);
  assert.throws(() => readRole(loose, 'web'), /group or others/);
  chmodSync(join(loose, '.env.web'), 0o600);

  writeFileSync(
    join(loose, '.env.web'),
    'PORT=3200\nAPI_INTERNAL_URL=http://127.0.0.1:3001\nEXTRA=1\n',
    { mode: 0o600 },
  );
  assert.throws(() => readRole(loose, 'web'), /exactly the expected keys/);

  writeFileSync(
    join(loose, '.env.web'),
    'PORT=3200\nAPI_INTERNAL_URL=http://127.0.0.1:9999\n',
    { mode: 0o600 },
  );
  assert.throws(
    () => readRole(loose, 'web'),
    /API_INTERNAL_URL does not match/,
  );

  const linked = checkout();
  setup(linked, { context: 'ctx', webPort: '3300', postgresPort: '15434' });
  rmSync(join(linked, '.env.web'));
  symlinkSync(join(root, '.env.web'), join(linked, '.env.web'));
  assert.throws(() => readRole(linked, 'web'), /regular file/);
});

test('a credential that does not match .env.postgres is refused', () => {
  const other = checkout();
  setup(other, { context: 'ctx', webPort: '3400', postgresPort: '15435' });
  writeFileSync(
    join(other, '.env.postgres'),
    'POSTGRES_PASSWORD=a\nGAME_MIGRATE_PASSWORD=b\nGAME_RUNTIME_PASSWORD=c\n',
    { mode: 0o600 },
  );
  assert.throws(() => readRole(other, 'api'), /credential does not match/);
  assert.throws(() => readRole(other, 'migrate'), /credential does not match/);
  assert.equal(readRole(other, 'postgres').GAME_MIGRATE_PASSWORD, 'b');
});
