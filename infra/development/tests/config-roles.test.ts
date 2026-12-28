// Specification tests of the development configuration: setup's choices, the base roles and the literal grammar.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test, vi } from 'vitest';
import { projectName } from '../config/checkout.ts';
import { setup } from '../config/host.ts';
import { readRole } from '../config/role.ts';
import { checkout, dbOnly, options, read, write } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);

test('DEV-5 two checkouts have different project names', () => {
  const root = checkout();
  assert.match(projectName(root), /^offscreen-[0-9a-f]{16}$/);
  assert.notEqual(projectName(root), projectName(checkout()));
});

test('DEV-5 DEV-42 each role receives only its own variables and the explicit HTTPS upstream', () => {
  const root = dbOnly();
  assert.deepEqual(readRole(root, 'web'), {
    PORT: '3100',
    API_INTERNAL_URL: 'https://127.0.0.1:3101',
  });
  assert.deepEqual(readRole(root, 'compose'), {
    COMPOSE_PROJECT_NAME: projectName(root),
    DOCKER_CONTEXT: 'desktop-linux',
    WEB_PORT: '3100',
    API_PORT: '3101',
    POSTGRES_PORT: '15432',
  });
  const { DATABASE_URL: migrator, ...migrate } = readRole(root, 'migrate');
  assert.deepEqual(migrate, {
    DB_MIGRATE_EXPECTED_DATABASE: 'game',
    DB_MIGRATE_EXPECTED_ROLE: 'game_migrate',
  });
  const {
    DATABASE_URL: runtime,
    BETTER_AUTH_SECRET: secret,
    ...api
  } = readRole(root, 'api');
  assert.deepEqual(api, {
    API_HOST: '127.0.0.1',
    API_PORT: '3101',
    DB_POOL_MAX: '2',
    APP_ORIGIN: 'http://127.0.0.1:3100',
    BETTER_AUTH_COOKIE_PREFIX: projectName(root),
    GITHUB_CLIENT_ID: '',
    GITHUB_CLIENT_SECRET: '',
  });
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  const passwords = readRole(root, 'postgres');
  assert.equal(
    runtime,
    `postgresql://game_runtime:${passwords.GAME_RUNTIME_PASSWORD}@127.0.0.1:15432/game`,
  );
  assert.equal(
    migrator,
    `postgresql://game_migrate:${passwords.GAME_MIGRATE_PASSWORD}@127.0.0.1:15432/game`,
  );
  assert.equal(new Set(Object.values(passwords)).size, 3);
});

test('DEV-42 the bootstrap password reaches no application', () => {
  const root = dbOnly();
  const { POSTGRES_PASSWORD: bootstrap } = readRole(root, 'postgres');
  for (const role of ['api', 'web', 'migrate'] as const) {
    const values = Object.values(readRole(root, role)).join('\n');
    assert.ok(!values.includes(bootstrap), role);
  }
});

test.each([
  { context: '' },
  { context: 'a b' },
  { webPort: '0' },
  { webPort: '1023' },
  { webPort: '65536' },
  { webPort: '03100' },
  { apiPort: '03101' },
  { apiPort: ' 3101' },
  { apiPort: '3101x' },
  { apiPort: '3100' },
  { postgresPort: '3101' },
  { postgresPort: '3100' },
  { apiPort: undefined },
])('DEV-7 setup writes nothing for bad input: %j', (bad) => {
  const fresh = checkout();
  assert.throws(
    () => setup(fresh, { ...options(), ...bad }),
    /docker context|exact decimal port|must all differ/,
  );
  assert.deepEqual(readdirSync(fresh), []);
});

const WEB = 'PORT=3400\nAPI_INTERNAL_URL=https://127.0.0.1:3401\n';

test.each([
  ['a repeated key', `${WEB}PORT=3400\n`],
  ['double quotes', WEB.replace('3400', '"3400"')],
  ['single quotes', WEB.replace('3400', "'3400'")],
  ['interpolation', WEB.replace('3400', '${WEB}')],
  ['a comment after a value', WEB.replace('3400', '3400 # c')],
  ['an escape', WEB.replace('3400', '3400\\n')],
  ['a comment line', `# c\n${WEB}`],
  ['export', `export ${WEB}`],
  ['an empty line at the end', `${WEB}\n`],
  ['no newline at the end', WEB.slice(0, -1)],
  ['a carriage return', WEB.replace('\n', '\r\n')],
  ['a NUL', WEB.replace('3400', '34\u000000')],
  ['an empty value', WEB.replace('3400', '')],
  ['a space inside a value', WEB.replace('3400', '34 00')],
])(
  'DEV-35 literal grammar rejects every ambiguous construct without echoing it: %s',
  (_, text) => {
    const dir = dbOnly('3400', '3401');
    write(dir, '.env.web', text);
    assert.throws(() => readRole(dir, 'web'), {
      message:
        /^\.env\.web(: PORT must not be empty| must be literal KEY=value lines(; line \d is not|; it must end with exactly one newline)?| must not repeat a key; line \d does| contains forbidden characters)$/,
    });
  },
);

test('DEV-35 a role file with a key it may not carry is refused', () => {
  const dir = dbOnly('3400', '3401');
  write(dir, '.env.web', `${WEB}EXTRA=1\n`);
  assert.throws(() => readRole(dir, 'web'), /exactly the expected keys/);
});

test.each([
  'http://127.0.0.1:3401',
  'https://127.0.0.1:9999',
  'https://localhost:3401',
])('DEV-35 Web is refused another API address: %s', (url) => {
  const dir = dbOnly('3400', '3401');
  write(dir, '.env.web', `PORT=3400\nAPI_INTERNAL_URL=${url}\n`);
  assert.throws(
    () => readRole(dir, 'web'),
    /API_INTERNAL_URL does not match this checkout/,
  );
});

test.each(['api', 'migrate'] as const)(
  'DEV-35 a credential that does not match .env.postgres is refused: %s',
  (role) => {
    const dir = dbOnly();
    const [a, b, c] = ['a', 'b', 'c'].map((letter) => letter.repeat(43));
    write(
      dir,
      '.env.postgres',
      `POSTGRES_PASSWORD=${String(a)}\nGAME_MIGRATE_PASSWORD=${String(b)}\nGAME_RUNTIME_PASSWORD=${String(c)}\n`,
    );
    assert.throws(
      () => readRole(dir, role),
      /DATABASE_URL credential does not match \.env\.postgres$/,
    );
  },
);

test('DEV-35 a malformed credential in .env.postgres is refused', () => {
  const dir = dbOnly();
  write(
    dir,
    '.env.postgres',
    'POSTGRES_PASSWORD=a\nGAME_MIGRATE_PASSWORD=b\nGAME_RUNTIME_PASSWORD=c\n',
  );
  assert.throws(() => readRole(dir, 'postgres'), /generated base64url/);
});

test.each([
  ['a query', (url: string) => `${url}?sslmode=disable`],
  ['another port', (url: string) => url.replace('15432', '15439')],
  ['another database', (url: string) => url.replace('/game', '/other')],
  ['another host', (url: string) => url.replace('127.0.0.1', 'localhost')],
  [
    'another login',
    (url: string) => url.replace('game_migrate', 'game_runtime'),
  ],
])('DEV-35 a database address with %s is refused', (_, change) => {
  const dir = dbOnly();
  const url = change(readRole(dir, 'migrate').DATABASE_URL);
  write(
    dir,
    '.env.migrate',
    `DATABASE_URL=${url}\nDB_MIGRATE_EXPECTED_DATABASE=game\nDB_MIGRATE_EXPECTED_ROLE=game_migrate\n`,
  );
  assert.throws(() => readRole(dir, 'migrate'), /DATABASE_URL does not match/);
});

test.each([
  [
    'a line that is no setting',
    `${WEB}marker value\n`,
    '.env.web must be literal KEY=value lines; line 3 is not',
  ],
  [
    'a repeated key',
    `${WEB}PORT=999\n`,
    '.env.web must not repeat a key; line 3 does',
  ],
  [
    'a setting it does not take',
    `${WEB}MARKER=marker\n`,
    '.env.web must contain exactly the expected keys; line 3 is not one of them',
  ],
  [
    'a missing setting',
    'PORT=3400\n',
    '.env.web must contain exactly the expected keys; API_INTERNAL_URL is missing',
  ],
])(
  'DEV-63 a refused settings file names the line or setting, and no value: %s',
  (_, text, message) => {
    const dir = dbOnly('3400', '3401');
    write(dir, '.env.web', text);
    assert.throws(() => readRole(dir, 'web'), { message });
  },
);

test('DEV-63 an incomplete group of settings names them all', () => {
  const dir = dbOnly('3400', '3401');
  write(dir, '.env.api', `${read(dir, '.env.api')}STRIPE_SECRET_KEY=marker\n`);
  assert.throws(() => readRole(dir, 'api'), {
    message:
      '.env.api must contain exactly the expected keys; STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_MEMBERSHIP_PRICE_ID go all or none',
  });
});

test('DEV-63 a generated password that was changed is named by its setting', () => {
  const dir = dbOnly('3400', '3401');
  write(
    dir,
    '.env.postgres',
    read(dir, '.env.postgres').replace(
      /^GAME_MIGRATE_PASSWORD=.*$/m,
      'GAME_MIGRATE_PASSWORD=marker',
    ),
  );
  assert.throws(() => readRole(dir, 'postgres'), {
    message:
      '.env.postgres: GAME_MIGRATE_PASSWORD is not a generated base64url password',
  });
});

test.each([
  ['no newline at the end', WEB.slice(0, -1)],
  ['an empty line at the end', `${WEB}\n`],
])('DEV-63 a file with %s is told so', (_, text) => {
  const dir = dbOnly('3400', '3401');
  write(dir, '.env.web', text);
  assert.throws(() => readRole(dir, 'web'), {
    message:
      '.env.web must be literal KEY=value lines; it must end with exactly one newline',
  });
});
