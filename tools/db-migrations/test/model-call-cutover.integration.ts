// Specification test of the model_call cutover migration (MEX-03; migration 0030) on a real
// PostgreSQL. The fixture module provisions the throwaway roles and clones. The "before" database is the real
// history through 0029 with legacy story_model_call rows in every state: an erased story, outstanding
// (authorized and held) calls with their Usage attempts, and a released-and-retried key `/2`. Legacy data
// is written as a superuser with triggers and foreign keys off, so the precondition cases can break it.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import type pg from 'pg';
import { createMigrationService } from '@offscreen/db/migrate';
import * as registry from '../src/index';
import {
  HISTORY,
  ORDINARY,
  ROLES,
  adminBase,
  admin,
  at,
  baseDatabase,
  clone,
  createdDatabases,
  createdRoles,
  historyCopy,
  insert,
  messages,
  migrate,
  password,
  run,
  teardown,
  withClient,
  type Clone,
  type Row,
} from './text-store-fixture';

const STATES = [
  'recorded',
  'reserved',
  'authorized',
  'held',
  'accepted',
  'settled',
  'released',
] as const;
const DAY = '2026-03-04T05:06:07.891234Z';

interface Seeded {
  readonly callIds: readonly string[];
}
let seeded: Seeded;

const digestOf = (text: string) =>
  createHash('sha256').update(text).digest('hex');

async function text(
  client: pg.Client,
  scope: string,
  body: string,
  erased: boolean,
) {
  const id = randomUUID();
  await insert(client, 'stored_text', {
    id,
    scope_id: scope,
    digest: digestOf(body),
    byte_length: Buffer.byteLength(body),
    encoding: 'raw',
    base_id: null,
    depth: 0,
    chain_bytes: 0,
    payload: erased ? null : Buffer.from(body),
    erased_at: erased ? DAY : null,
    created_at: DAY,
  });
  return id;
}

async function operation(client: pg.Client) {
  const id = randomUUID();
  await insert(client, 'usage_operation', {
    id,
    task_key: randomUUID(),
    mode: 'scripted',
    account_id: randomUUID(),
    cap_microusd: 1000,
    max_attempts: 100,
    deadline: DAY,
    actor_id: 'actor',
    purpose: 'story',
    opened_at: DAY,
    opened_day: '2026-03-04',
    attempt_count: 0,
  });
  await insert(client, 'usage_allocation', {
    operation_id: id,
    source: 'llm',
    provider: 'openai',
    item: 'gpt',
    cap_microusd: 1000,
    settled_microusd: 0,
    reserved_microusd: 0,
  });
  return id;
}

async function usageAttempt(
  client: pg.Client,
  operationId: string,
  key: string,
  state: 'reserved' | 'authorized' | 'released',
) {
  const id = randomUUID();
  await insert(client, 'usage_attempt', {
    id,
    operation_id: operationId,
    attempt_key: key,
    source: 'llm',
    provider: 'openai',
    item: 'gpt',
    amount_microusd: 100,
    state,
    authorized_at: state === 'authorized' ? DAY : null,
  });
  return id;
}

/** One story with one attempt and one legacy call in every state, plus a retried key and an outstanding held call. */
async function seedStory(client: pg.Client, erased: boolean) {
  const storyId = randomUUID();
  await insert(client, 'text_scope', {
    id: storyId,
    erased_at: erased ? DAY : null,
  });
  const operationId = await operation(client);
  const attemptId = randomUUID();
  await insert(client, 'story_attempt', {
    id: attemptId,
    story_id: storyId,
    step_id: randomUUID(),
    number: 1,
    state: 'running',
    actor_id: 'actor',
    operation_id: operationId,
    cap_microusd: 1000,
    start_deadline: DAY,
  });
  const ids: string[] = [];
  const calls: { state: string; key: string; held?: boolean }[] = [
    ...STATES.map((state) => ({ state, key: '1' })),
    { state: 'authorized', key: '2' },
    { state: 'held', key: '1' },
  ];
  for (const [index, call] of calls.entries()) {
    const ordinal = index + 1;
    const reservation = `story-play/${attemptId}/${String(ordinal)}/${call.key}`;
    const physical = ['authorized', 'held', 'accepted', 'settled'].includes(
      call.state,
    )
      ? await usageAttempt(
          client,
          operationId,
          reservation,
          call.state === 'authorized' || call.state === 'held'
            ? 'authorized'
            : 'reserved',
        )
      : null;
    const id = randomUUID();
    ids.push(id);
    const hasResult = call.state === 'accepted' || call.state === 'settled';
    await insert(client, 'story_model_call', {
      id,
      story_id: storyId,
      attempt_id: attemptId,
      ordinal,
      deadline: DAY,
      input_text_id: await text(
        client,
        storyId,
        `in ${String(ordinal)}`,
        erased,
      ),
      reservation_key: reservation,
      physical_attempt_key: physical,
      state: call.state,
      result_text_id:
        hasResult && call.state === 'accepted'
          ? await text(client, storyId, `out ${String(ordinal)}`, erased)
          : null,
      result_digest:
        hasResult && call.state === 'accepted' ? digestOf('result') : null,
      evidence: { ordinal, cleanup: 'confirmed' },
      created_at: DAY,
    });
  }
  return ids;
}

before(async () => {
  assert.ok(admin, 'DB_TEST_ADMIN_URL is required (disposable instance only)');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(adminBase.hostname));
  const taken = await withClient(admin, (client) =>
    client.query('SELECT 1 FROM pg_roles WHERE rolname = ANY($1)', [ROLES]),
  );
  assert.equal(taken.rowCount, 0, `refusing preexisting ${ROLES.join(', ')}`);
  for (const role of ROLES) {
    await run(admin, [
      `CREATE ROLE ${role} ${ORDINARY} PASSWORD '${password}'`,
    ]);
    createdRoles.push(role);
  }
  await run(admin, [`CREATE DATABASE ${baseDatabase}`]);
  createdDatabases.push(baseDatabase);
  await run(admin, [
    `REVOKE CONNECT, TEMPORARY ON DATABASE ${baseDatabase} FROM PUBLIC`,
    `GRANT CONNECT, CREATE ON DATABASE ${baseDatabase} TO game_migrate`,
    `GRANT CONNECT ON DATABASE ${baseDatabase} TO game_runtime`,
  ]);
  const superUrl = at(
    adminBase,
    adminBase.username,
    decodeURIComponent(adminBase.password),
    baseDatabase,
  );
  await run(superUrl, [
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
    'ALTER SCHEMA public OWNER TO game_migrate',
    'GRANT USAGE ON SCHEMA public TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime',
  ]);
  // The "before" state: the real history up to and including 0029.
  await createMigrationService().applyMigrations(
    {
      connectionString: at(adminBase, 'game_migrate', password, baseDatabase),
      expectedDatabase: baseDatabase,
      expectedRole: 'game_migrate',
    },
    historyCopy('before', { through: '0029_story_attempt_recovery_order.sql' }),
  );
  seeded = await withClient(superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    return {
      callIds: [
        ...(await seedStory(client, false)),
        ...(await seedStory(client, true)),
      ],
    };
  });
});
after(teardown);

const OLD_ROWS = `SELECT c.id, a.operation_id, c.ordinal, c.story_id, c.deadline, c.input_text_id,
    c.reservation_key, c.physical_attempt_key, c.state, c.result_text_id, c.result_digest, c.evidence, c.created_at
  FROM story_model_call c JOIN story_attempt a ON a.id = c.attempt_id ORDER BY c.id`;
const NEW_ROWS = `SELECT id, operation_id, ordinal, scope_id AS story_id, deadline, input_text_id,
    reservation_key, usage_attempt_id::text AS physical_attempt_key, state, result_text_id, result_digest, evidence, created_at
  FROM model_call ORDER BY id`;

/** Every table the registry declares, by schema and name. */
function declaredTables(): string[] {
  return Object.values(registry)
    .filter((value) => is(value, PgTable))
    .map((table) => {
      const { schema, name } = getTableConfig(table);
      return `${schema ?? 'public'}.${name}`;
    });
}

async function rowsOf(url: string, query: string): Promise<Row[]> {
  return withClient(url, async (client) => {
    const result = await client.query<Row>(query);
    return result.rows;
  });
}

const count = async (url: string, table: string) =>
  Number((await rowsOf(url, `SELECT count(*) AS n FROM ${table}`))[0]?.n);

test('the migrations copy every call, leave a held one authorized for recovery to settle (0044), keep Usage rows and erased texts, and drop story_model_call', async () => {
  const target = await clone('copy');
  const before = await rowsOf(target.superUrl, OLD_ROWS);
  const usageBefore = await rowsOf(
    target.superUrl,
    'SELECT * FROM usage_attempt ORDER BY id',
  );
  const textsBefore = await rowsOf(
    target.superUrl,
    'SELECT id, erased_at, payload IS NULL AS gone FROM stored_text ORDER BY id',
  );
  assert.equal(before.length, seeded.callIds.length);
  assert.deepEqual(
    new Set(before.map((row) => row.state)),
    new Set(STATES),
    'every state is seeded',
  );
  assert.ok(
    before.some((row) => String(row.reservation_key).endsWith('/2')),
    'a released-and-retried key is seeded',
  );
  await migrate(target, HISTORY);
  assert.deepEqual(
    await rowsOf(target.superUrl, NEW_ROWS),
    before.map((row) =>
      row.state === 'held' ? { ...row, state: 'authorized' } : row,
    ),
  );
  // Later migrations add columns to usage_attempt; the rows keep every value they had.
  const kept = Object.keys(usageBefore[0] ?? {}).join(', ');
  assert.deepEqual(
    await rowsOf(
      target.superUrl,
      `SELECT ${kept} FROM usage_attempt ORDER BY id`,
    ),
    usageBefore,
    'Usage rows, outstanding liabilities included, are untouched',
  );
  assert.deepEqual(
    await rowsOf(
      target.superUrl,
      'SELECT id, erased_at, payload IS NULL AS gone FROM stored_text ORDER BY id',
    ),
    textsBefore,
  );
  const [gone] = await rowsOf(
    target.superUrl,
    "SELECT to_regclass('story_model_call') IS NULL AS gone",
  );
  assert.equal(gone?.gone, true);
  await grants(target);
});

test('0045 leaves a held attempt to recovery: sealed when it carries a proposal, running otherwise, and refuses the state from then on', async () => {
  const target = await clone('held_attempts');
  const attempt = (state: string, proposal: string | null) => ({
    id: randomUUID(),
    story_id: randomUUID(),
    step_id: randomUUID(),
    number: 1,
    state,
    failure_reason: state === 'failed' ? 'deadline' : null,
    actor_id: 'actor',
    operation_id: randomUUID(),
    cap_microusd: 1000,
    start_deadline: DAY,
    execution_ref: 'execution',
    proposal,
    updated_at: DAY,
  });
  const cases = [
    [attempt('held', '{"options":[]}'), 'sealed'],
    [attempt('held', null), 'running'],
    [attempt('failed', null), 'failed'],
    [attempt('published', '{"options":[]}'), 'published'],
  ] as const;
  await withClient(target.superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    for (const [row] of cases) {
      await insert(client, 'story_attempt', row);
    }
  });
  const kept = `SELECT id, execution_ref, proposal, failure_reason, updated_at FROM story_attempt ORDER BY id`;
  const before = await rowsOf(target.superUrl, kept);
  await migrate(target, HISTORY);
  assert.deepEqual(await rowsOf(target.superUrl, kept), before);
  const states = new Map(
    (await rowsOf(target.superUrl, 'SELECT id, state FROM story_attempt')).map(
      (row) => [row.id, row.state],
    ),
  );
  for (const [row, state] of cases) {
    assert.equal(states.get(row.id), state);
  }
  await assert.rejects(
    run(target.superUrl, [`UPDATE story_attempt SET state = 'held'`]),
    /story_attempt_state_check/,
  );
});

test('the whole history leaves exactly the declared tables; only usage_archive holds others', async () => {
  const target = await clone('declared_tables');
  await migrate(target, HISTORY);
  const live = await rowsOf(
    target.superUrl,
    `SELECT schemaname || '.' || tablename AS name FROM pg_tables
      WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'drizzle', 'usage_archive')`,
  );
  assert.deepEqual(live.map((row) => row.name).sort(), declaredTables().sort());
});

test('0046 refuses, and drops nothing, while a replaced Story Play table holds a row', async () => {
  const target = await clone('replaced_tables');
  await run(target.superUrl, [
    'SET session_replication_role = replica',
    `INSERT INTO story_diagnostic_designation (story_id, user_id, granted_by, purpose)
      VALUES (gen_random_uuid(), 'user', 'user', 'development-inspection')`,
  ]);
  await assert.rejects(migrate(target, HISTORY), (error) =>
    messages(error).includes('story_diagnostic_designation holds rows'),
  );
  const [kept] = await rowsOf(
    target.superUrl,
    `SELECT to_regclass('working_set') IS NOT NULL AS kept`,
  );
  assert.equal(kept?.kept, true);
});

test('SP-163 the migration keeps stored tool calls in the order they were shown in, and later ones follow them', async () => {
  const target = await clone('tool_calls');
  const call = (effectKey: string, createdAt: string) => ({
    story_id: randomUUID(),
    attempt_id: randomUUID(),
    effect_key: effectKey,
    tool: 'write_file',
    input_digest: digestOf('input'),
    state: 'applied',
    created_at: createdAt,
  });
  await withClient(target.superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    await insert(client, 'story_tool_call', call('c', '2026-03-04T05:06:09Z'));
    await insert(client, 'story_tool_call', call('b', '2026-03-04T05:06:08Z'));
    await insert(client, 'story_tool_call', call('a', '2026-03-04T05:06:08Z'));
  });
  await migrate(target, HISTORY);
  await withClient(target.superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    await insert(client, 'story_tool_call', call('d', '2026-03-04T05:06:07Z'));
  });
  const rows = await rowsOf(
    target.superUrl,
    'SELECT effect_key FROM story_tool_call ORDER BY sequence',
  );
  assert.deepEqual(
    rows.map((row) => row.effect_key),
    ['a', 'b', 'c', 'd'],
  );
});

/** The runtime role reads, inserts and updates model_call but never deletes from it. */
async function grants(target: Clone) {
  await withClient(target.runtimeUrl, async (client) => {
    await client.query('SELECT count(*) FROM model_call');
    await client.query(
      'UPDATE model_call SET state = state WHERE id = (SELECT id FROM model_call LIMIT 1)',
    );
    await assert.rejects(
      client.query('DELETE FROM model_call'),
      /permission denied/,
    );
  });
}

/** Legacy rows on which the migration must stop: the break, and the error it raises. */
const REFUSED: readonly {
  readonly name: string;
  readonly break: readonly string[];
  readonly error: RegExp;
}[] = [
  {
    name: 'a call whose attempt is gone',
    break: [
      'DELETE FROM story_attempt WHERE id = (SELECT attempt_id FROM story_model_call ORDER BY id LIMIT 1)',
    ],
    error: /no attempt with an operation/,
  },
  {
    name: 'a physical attempt key that is not a uuid',
    break: [
      "UPDATE story_model_call SET physical_attempt_key = 'not-a-uuid' WHERE physical_attempt_key IS NOT NULL",
    ],
    error: /not a Usage attempt of their operation/,
  },
  {
    name: 'a physical attempt of another operation',
    break: [
      `UPDATE story_model_call SET physical_attempt_key = (SELECT u.id::text FROM usage_attempt u
         JOIN story_attempt a ON a.operation_id = u.operation_id
         WHERE a.id <> story_model_call.attempt_id LIMIT 1) WHERE physical_attempt_key IS NOT NULL`,
    ],
    error: /not a Usage attempt of their operation/,
  },
  {
    name: 'a Usage attempt under another key',
    break: [
      "UPDATE usage_attempt SET attempt_key = 'other-key' WHERE id = (SELECT physical_attempt_key::uuid FROM story_model_call WHERE physical_attempt_key IS NOT NULL ORDER BY id LIMIT 1)",
    ],
    error: /under another key/,
  },
  {
    name: 'a state outside the closed list',
    break: ["UPDATE story_model_call SET state = 'bogus'"],
    error: /outside the closed list/,
  },
  {
    name: 'an input text that does not exist',
    break: [
      'DELETE FROM stored_text WHERE id = (SELECT input_text_id FROM story_model_call ORDER BY id LIMIT 1)',
    ],
    error: /text or scope that does not exist/,
  },
  {
    name: 'a result text that does not exist',
    break: [
      'DELETE FROM stored_text WHERE id = (SELECT result_text_id FROM story_model_call WHERE result_text_id IS NOT NULL LIMIT 1)',
    ],
    error: /text or scope that does not exist/,
  },
  {
    name: 'a story that is not a text scope',
    break: [
      'DELETE FROM text_scope WHERE id = (SELECT story_id FROM story_model_call ORDER BY id LIMIT 1)',
    ],
    error: /text or scope that does not exist/,
  },
  {
    name: 'a reservation key without a suffix',
    break: [
      "UPDATE story_model_call SET reservation_key = 'story-play/x' WHERE id = (SELECT id FROM story_model_call ORDER BY id LIMIT 1)",
    ],
    error: /without a positive/,
  },
  {
    name: 'a reservation key with suffix 0',
    break: [
      "UPDATE story_model_call SET reservation_key = 'story-play/x/0' WHERE id = (SELECT id FROM story_model_call ORDER BY id LIMIT 1)",
    ],
    error: /without a positive/,
  },
  {
    name: 'a reservation key repeated within one operation',
    break: [
      `UPDATE story_model_call SET reservation_key = (SELECT reservation_key FROM story_model_call o
         WHERE o.attempt_id = story_model_call.attempt_id ORDER BY o.ordinal LIMIT 1)
         WHERE ordinal = 2`,
    ],
    error: /repeat within one operation/,
  },
];

for (const refused of REFUSED) {
  test(`the migration refuses ${refused.name} and leaves story_model_call intact`, async () => {
    const target = await clone(
      refused.name.replaceAll(/[^a-z]+/g, '_').slice(0, 30),
    );
    await withClient(target.superUrl, async (client) => {
      await client.query('SET session_replication_role = replica');
      for (const statement of refused.break) {
        await client.query(statement);
      }
    });
    const rows = await rowsOf(target.superUrl, OLD_ROWS);
    const total = await count(target.superUrl, 'story_model_call');
    await assert.rejects(migrate(target, HISTORY), (error: unknown) => {
      assert.match(messages(error), refused.error);
      return true;
    });
    assert.equal(await count(target.superUrl, 'story_model_call'), total);
    assert.deepEqual(await rowsOf(target.superUrl, OLD_ROWS), rows);
    const [created] = await rowsOf(
      target.superUrl,
      "SELECT to_regclass('model_call') IS NULL AS absent",
    );
    assert.equal(created?.absent, true, 'nothing was created or copied');
  });
}
