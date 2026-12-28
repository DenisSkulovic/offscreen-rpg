// Specification test of the move of the tool calls under an agent's turn (migration 0049) on a real
// PostgreSQL. The database before it is the history through 0048, with attempts, their tool calls and
// workspace revisions written as a superuser with triggers and foreign keys off.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  HISTORY,
  clone,
  createBase,
  insert,
  migrate,
  run,
  teardown,
  withClient,
  type Clone,
  type Row,
} from './text-store-fixture.ts';

const DAY = '2026-03-04T05:06:07.891234Z';
const digest = createHash('sha256').update('input').digest('hex');

interface Seeded {
  readonly storyId: string;
  readonly attemptIds: readonly [string, string];
}
let seeded: readonly [Seeded, Seeded];
let target: Clone;
let before: { calls: Row[]; revisions: Row[] };

/** A story with two attempts: the first made two tool calls and changed a file, the second none. */
async function seedStory(
  client: Parameters<typeof insert>[0],
): Promise<Seeded> {
  const storyId = randomUUID();
  const stepId = randomUUID();
  const attemptIds = [randomUUID(), randomUUID()] as const;
  for (const [index, id] of attemptIds.entries()) {
    await insert(client, 'story_attempt', {
      id,
      story_id: storyId,
      step_id: stepId,
      number: index + 1,
      state: 'published',
      actor_id: 'actor',
      operation_id: randomUUID(),
      cap_microusd: 1000,
      start_deadline: DAY,
    });
  }
  for (const effectKey of ['first', 'second']) {
    await insert(client, 'story_tool_call', {
      story_id: storyId,
      attempt_id: attemptIds[0],
      effect_key: effectKey,
      tool: 'write_file',
      input_digest: digest,
      state: 'applied',
      created_at: DAY,
    });
  }
  await insert(client, 'story_workspace_revision', {
    story_id: storyId,
    step_id: stepId,
    path: 'draft.md',
    revision: 1,
    deleted: true,
    attempt_id: attemptIds[0],
    tool_call_key: 'first',
    created_at: DAY,
  });
  return { storyId, attemptIds };
}

async function rowsOf(url: string, text: string): Promise<Row[]> {
  return withClient(
    url,
    async (client) => (await client.query<Row>(text)).rows,
  );
}

const REVISIONS = `SELECT * FROM story_workspace_revision ORDER BY story_id`;

beforeAll(async () => {
  seeded = await createBase(
    '0048_drop_story_document_class',
    async (client) => {
      await client.query('SET session_replication_role = replica');
      return [await seedStory(client), await seedStory(client)] as const;
    },
  );
  target = await clone('agent_turn');
  before = {
    calls: await rowsOf(
      target.superUrl,
      `SELECT story_id AS scope_id, attempt_id AS turn_id, effect_key, tool, input_digest, state,
          result_text_id, created_at, sequence FROM story_tool_call ORDER BY sequence`,
    ),
    revisions: await rowsOf(target.superUrl, REVISIONS),
  };
  await migrate(target, HISTORY);
});

afterAll(teardown);

test('MIG-17 every tool call and workspace revision is kept, each call under a turn of its story', async () => {
  assert.equal(before.calls.length, 4);
  assert.deepEqual(
    await rowsOf(
      target.superUrl,
      `SELECT scope_id, turn_id, effect_key, tool, input_digest, state, result_text_id, created_at,
          sequence FROM agent_tool_call ORDER BY sequence`,
    ),
    before.calls,
  );
  assert.deepEqual(await rowsOf(target.superUrl, REVISIONS), before.revisions);
});

test('SP-205 each attempt has a turn with its id and story, those without a call too', async () => {
  const expected = seeded
    .flatMap(({ storyId, attemptIds }) =>
      attemptIds.map((id) => ({ id, scope_id: storyId })),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(
    await rowsOf(
      target.superUrl,
      'SELECT id, scope_id FROM agent_turn ORDER BY id',
    ),
    expected,
  );
});

test('SP-205 AGT-177 a tool call naming a turn of another scope, and an attempt without its turn, are refused', async () => {
  const [mine, theirs] = seeded;
  const refused = (constraint: string) => (error: unknown) =>
    Reflect.get(Object(error), 'code') === '23503' &&
    Reflect.get(Object(error), 'constraint') === constraint;
  await withClient(target.runtimeUrl, async (client) => {
    await assert.rejects(
      insert(client, 'agent_tool_call', {
        scope_id: mine.storyId,
        turn_id: theirs.attemptIds[0],
        effect_key: 'foreign',
        tool: 'write_file',
        input_digest: digest,
        state: 'applied',
      }),
      refused('agent_tool_call_scope_id_turn_id_fkey'),
    );
  });
  await withClient(target.superUrl, async (client) => {
    await client.query('BEGIN');
    // Only the new key is in question: the attempt's other parents were never stored.
    await client.query(
      'ALTER TABLE story_attempt DROP CONSTRAINT story_attempt_story_id_step_id_fkey, DROP CONSTRAINT story_attempt_operation_id_fkey',
    );
    await assert.rejects(
      insert(client, 'story_attempt', {
        id: randomUUID(),
        story_id: mine.storyId,
        step_id: randomUUID(),
        number: 1,
        state: 'published',
        actor_id: 'actor',
        operation_id: randomUUID(),
        cap_microusd: 1000,
        start_deadline: DAY,
      }),
      refused('story_attempt_story_id_id_fkey'),
    );
    await client.query('ROLLBACK');
  });
});

test('SP-205 the runtime role never changes or removes a turn', async () => {
  await withClient(target.runtimeUrl, async (client) => {
    for (const statement of [
      'UPDATE agent_turn SET scope_id = scope_id',
      'DELETE FROM agent_turn',
    ]) {
      await assert.rejects(client.query(statement), /permission denied/);
    }
  });
});

test('AGT-176 a call recorded afterwards follows the stored ones', async () => {
  const [mine] = seeded;
  await run(target.runtimeUrl, [
    `INSERT INTO agent_tool_call (scope_id, turn_id, effect_key, tool, input_digest, state)
      VALUES ('${mine.storyId}', '${mine.attemptIds[1]}', 'later', 'write_file', '${digest}', 'applied')`,
  ]);
  const rows = await rowsOf(
    target.superUrl,
    'SELECT effect_key FROM agent_tool_call ORDER BY sequence DESC LIMIT 1',
  );
  assert.deepEqual(rows, [{ effect_key: 'later' }]);
});

test('SP-205 nothing of the turn and call tables is named for a story or an attempt', async () => {
  const names = await rowsOf(
    target.superUrl,
    `SELECT c.relname AS name FROM pg_class c WHERE c.relname LIKE '%tool\\_call%' OR c.relname LIKE 'agent\\_%'
      UNION ALL SELECT conname FROM pg_constraint WHERE conrelid IN ('agent_turn'::regclass, 'agent_tool_call'::regclass)
      UNION ALL SELECT attname FROM pg_attribute
        WHERE attrelid IN ('agent_turn'::regclass, 'agent_tool_call'::regclass) AND attnum > 0 AND NOT attisdropped`,
  );
  // The revision's key to its call is the revision's own name, which the working files' table keeps.
  assert.deepEqual(
    names
      .map((row) => String(row.name))
      .filter((name) => /story|attempt/.test(name)),
    [],
  );
});
