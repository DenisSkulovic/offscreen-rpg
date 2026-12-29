// What the database records of the statements it runs, and who may read that, on a disposable PostgreSQL
// that is started as compose.yaml starts the development one and initialized by postgres-init.sh.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import { freePort } from './tests/free-port.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const file = (name: string) => readFileSync(join(HERE, name), 'utf8');
const { image, command } = z
  .object({
    services: z.object({
      postgres: z.object({
        image: z.string(),
        command: z.array(z.string()),
      }),
    }),
  })
  .parse(parse(file('../../compose.yaml'))).services.postgres;

/** A value that the record of statements may not hold. */
const PRIVATE = 'private-words-515151';
const container = `statements-test-${randomUUID()}`;
const passwords = {
  POSTGRES_PASSWORD: 'test-only-bootstrap',
  GAME_MIGRATE_PASSWORD: 'test-only-migrate',
  GAME_RUNTIME_PASSWORD: 'test-only-runtime',
};
const clients: pg.Client[] = [];
let port: string;

const docker = (args: readonly string[], input?: string): string =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    input,
  });

async function connect(user: string, password: string): Promise<pg.Client> {
  const client = new pg.Client({
    host: '127.0.0.1',
    port: Number(port),
    database: 'game',
    user,
    password,
  });
  await client.connect();
  clients.push(client);
  return client;
}

let runtime: pg.Client;
let viewer: pg.Client;

beforeAll(async () => {
  port = await freePort();
  const variables = Object.entries({
    ...passwords,
    POSTGRES_USER: 'postgres',
  }).flatMap(([name, value]) => ['-e', `${name}=${value}`]);
  docker([
    ...['run', '-d', '--name', container, '-p', `127.0.0.1:${port}:5432`],
    ...['--tmpfs', '/var/lib/postgresql', '-e', 'POSTGRES_DB=game'],
    ...variables,
    image,
    ...command,
  ]);
  // Over TCP: during its first start the server listens on its socket only.
  docker([
    ...['exec', container, 'timeout', '30', 'sh', '-c'],
    'until pg_isready -q -h 127.0.0.1 -U postgres; do sleep 0.1; done',
  ]);
  docker(
    ['exec', '-i', ...variables, container, 'bash', '-s'],
    file('postgres-init.sh'),
  );
  const bootstrap = await connect('postgres', passwords.POSTGRES_PASSWORD);
  await bootstrap.query(`set role game_migrate;
    create table words (words text);
    reset role`);
  // What `pnpm dev:data statements` applies; a second time changes nothing.
  await bootstrap.query(file('data-viewer.sql'));
  await bootstrap.query(file('data-viewer.sql'));
  await bootstrap.query(`alter role game_viewer password '${PRIVATE}'`);
  viewer = await connect('game_viewer', PRIVATE);
  runtime = await connect('game_runtime', passwords.GAME_RUNTIME_PASSWORD);

  // What an application sends: values apart from the text, a constant, and a utility statement.
  await runtime.query('insert into words (words) values ($1)', [PRIVATE]);
  await runtime.query('select words from words where words = $1', [PRIVATE]);
  await runtime.query(`select '${PRIVATE}' as typed_into_the_text`);
  await runtime.query(`set application_name = '${PRIVATE}'`);
}, 60_000);

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()));
  docker(['rm', '-f', '-v', container]);
});

const listed = async () => {
  const { rows } = await viewer.query<{ login: string; statement: string }>(
    file('statements.sql'),
  );
  return rows;
};

test('DEV-68 the list names a statement of the applications and who sent it', async () => {
  const rows = await listed();
  assert.ok(
    rows.some(
      ({ login, statement }) =>
        login === 'game_runtime' &&
        statement === 'insert into words (words) values ($1)',
    ),
    JSON.stringify(rows),
  );
});

test('DEV-69 no value that was sent can be read in what the database recorded', async () => {
  const { rows } = await viewer.query<{ query: string }>(
    'select query from statements.pg_stat_statements',
  );
  assert.ok(rows.some(({ query }) => query.includes('typed_into_the_text')));
  assert.deepEqual(
    rows.filter(({ query }) => query.includes(PRIVATE)),
    [],
  );
});

test('DEV-69 no utility statement is recorded', async () => {
  const { rows } = await viewer.query<{ query: string }>(
    'select query from statements.pg_stat_statements',
  );
  assert.deepEqual(
    rows.filter(({ query }) => /^\s*(set|alter|create|grant)\b/i.test(query)),
    [],
  );
});

test.each([
  'select * from statements.pg_stat_statements',
  'select * from statements.pg_stat_statements(true)',
  'select statements.pg_stat_statements_reset()',
])(
  'DEV-70 the login of the applications cannot read the record: %s',
  async (statement) => {
    await assert.rejects(runtime.query(statement), { code: '42501' });
  },
);

test('DEV-70 the login of the applications gets no right on the record through everyone', async () => {
  const { rows } = await runtime.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'statements' and has_table_privilege(c.oid, 'SELECT')`,
  );
  assert.deepEqual(rows, []);
});

test('DEV-23 the viewer cannot empty the record', async () => {
  await assert.rejects(
    viewer.query('select statements.pg_stat_statements_reset()'),
    { code: '42501' },
  );
});
