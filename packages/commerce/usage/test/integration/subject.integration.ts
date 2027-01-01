// The subject of an operation beside the release before, which also names the old column, and beside
// the one before that, which names only the old one (USG-317, USG-318). Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  bindExecution,
  closeOperation,
  findOperation,
  openOperation,
  settleAttempt,
} from '../fixtures/funded.js';
import { rows } from '../fixtures/provisional.js';
import {
  authorized,
  defaultAllocations,
  fundedAccount,
  operationIdOf,
  run,
  tomorrow,
} from '../fixtures/usage.js';

/** The history before the column of the subject. */
const BEFORE = '0076_account_closure';
/** The last migration of the release before: the column is there, and the old one may still fill. */
const SCHEMA_BEFORE = '0079_usage_held_column_goes';

let current: TestDatabase;

beforeAll(async () => {
  current = await createTestDatabase();
});

afterAll(async () => {
  await current.close();
});

/** An opening of a new task, to be repeated with the same or another subject. */
async function prepareOpening(on = current) {
  const { accountId } = await fundedAccount(on);
  const input = {
    taskKey: `task/${randomUUID()}`,
    mode: 'scripted' as const,
    accountId,
    allocations: defaultAllocations(1000n),
    maxAttempts: 3,
    deadline: tomorrow(),
    actorId: 'actor',
    purpose: 'opening',
  };
  return (subjectId: string | null) =>
    run(on.db, (tx, fin) => openOperation(tx, fin, { ...input, subjectId }));
}

async function readSubject(operationId: string, on = current) {
  return (await findOperation(on.db, { operationId }))?.subjectId;
}

/** The subject of an operation as the release before reads it, from either column. */
async function readAsBefore(operationId: string) {
  const found = await rows<{ subject: string | null }>(
    current.admin,
    `
      SELECT
        coalesce(subject_id, story_id) AS subject
      FROM
        usage_operation
      WHERE
        id = $1
    `,
    [operationId],
  );
  return found[0]?.subject;
}

test('USG-317 USG-11 USG-121 an operation that the release before opened, in both columns, is recognised by its subject and reports it', async () => {
  const open = await prepareOpening();
  const operationId = operationIdOf(await open('subject-1'));
  // The release before writes the subject to the old column too.
  await current.admin.query(
    `
      UPDATE usage_operation
      SET
        story_id = subject_id
      WHERE
        id = $1
    `,
    [operationId],
  );

  assert.deepEqual(await open('subject-1'), { kind: 'existing', operationId });
  assert.deepEqual(await open('subject-2'), { kind: 'conflict' });
  assert.deepEqual(await open(null), { kind: 'conflict' });
  assert.equal(await readSubject(operationId), 'subject-1');
});

test('USG-317 USG-114 the release before reads the subject of an operation opened here', async () => {
  const open = await prepareOpening();
  const operationId = operationIdOf(await open('subject-1'));

  assert.equal(await readAsBefore(operationId), 'subject-1');
});

test('USG-317 without the old column, as the release after leaves it, an operation is opened, repeated and read', async () => {
  const own = await createTestDatabase();
  try {
    // Only a statement of the program that names the column can fail.
    await own.admin.query(
      'ALTER TABLE usage_operation DROP COLUMN story_id CASCADE',
    );
    const open = await prepareOpening(own);
    const operationId = operationIdOf(await open('subject-1'));

    assert.deepEqual(await open('subject-1'), {
      kind: 'existing',
      operationId,
    });
    await run(own.db, (tx, fin) =>
      bindExecution(tx, fin, { operationId, execution: 'exec-1' }),
    );
    const attemptId = await authorized(own.db, operationId, 300n);
    const settled = await run(own.db, (tx, fin) =>
      settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
      }),
    );
    assert.equal(settled.kind, 'settled');
    const closed = await run(own.db, (tx, fin) =>
      closeOperation(tx, fin, {
        operationId,
        execution: 'exec-1',
        outcome: 'delivered',
      }),
    );
    assert.equal(closed.kind, 'closed');
    assert.equal(await readSubject(operationId, own), 'subject-1');
  } finally {
    await own.close();
  }
});

/** A database of the release before, holding `count` operations that only the old column names. */
async function createSchemaBefore(count: number): Promise<TestDatabase> {
  const old = await createTestDatabase({ upTo: SCHEMA_BEFORE });
  await old.admin.query('set session_replication_role = replica');
  await old.admin.query(
    `
      INSERT INTO
        usage_operation (
          id,
          task_key,
          mode,
          account_id,
          cap_microusd,
          max_attempts,
          deadline,
          actor_id,
          purpose,
          story_id,
          subject_id,
          opened_at,
          opened_day,
          attempt_count
        )
      SELECT
        gen_random_uuid(),
        'task/' || named.task,
        'scripted',
        gen_random_uuid(),
        1000,
        3,
        now(),
        'actor',
        'opening',
        named.story,
        named.subject,
        now(),
        current_date,
        0
      FROM
        (
          SELECT
            'old/' || n,
            'subject-' || n,
            NULL::text
          FROM
            generate_series(1, $1::int) AS numbered (n)
          UNION ALL
          VALUES
            ('both', 'subject-both', 'subject-both'),
            ('new', NULL, 'subject-new'),
            ('none', NULL, NULL)
        ) AS named (task, story, subject)
    `,
    [count],
  );
  await old.admin.query('set session_replication_role = origin');
  return old;
}

/** Each operation's task and its subject in the column of its own. */
async function listSubjects(on: TestDatabase) {
  return await rows(
    on.admin,
    `
      SELECT
        task_key,
        subject_id
      FROM
        usage_operation
      ORDER BY
        task_key
    `,
  );
}

test('USG-318 the migration of this release copies what only the old column names, and nothing else changes', async () => {
  const old = await createSchemaBefore(2);
  try {
    await old.migrate();

    assert.deepEqual(await listSubjects(old), [
      { task_key: 'task/both', subject_id: 'subject-both' },
      { task_key: 'task/new', subject_id: 'subject-new' },
      { task_key: 'task/none', subject_id: null },
      { task_key: 'task/old/1', subject_id: 'subject-1' },
      { task_key: 'task/old/2', subject_id: 'subject-2' },
    ]);
  } finally {
    await old.close();
  }
});

test('USG-318 with more than 100,000 subjects left to copy the migration of this release refuses and changes nothing', async () => {
  const old = await createSchemaBefore(100_001);
  try {
    await assert.rejects(old.migrate());

    const copied = await rows(
      old.admin,
      `
        SELECT
          count(*)::int AS subjects
        FROM
          usage_operation
        WHERE
          subject_id IS NOT NULL
      `,
    );
    assert.deepEqual(copied, [{ subjects: 2 }]);
  } finally {
    await old.close();
  }
}, 60_000);

/** A database before the column, holding `count` operations with a subject and one without. */
async function createOldDatabase(count: number): Promise<TestDatabase> {
  const old = await createTestDatabase({ upTo: BEFORE });
  // The accounts these rows name are no part of the case.
  await old.admin.query('set session_replication_role = replica');
  await old.admin.query(
    `
      INSERT INTO
        usage_operation (
          id,
          task_key,
          mode,
          account_id,
          cap_microusd,
          max_attempts,
          deadline,
          actor_id,
          purpose,
          story_id,
          opened_at,
          opened_day,
          attempt_count
        )
      SELECT
        gen_random_uuid(),
        'task/' || n,
        'scripted',
        gen_random_uuid(),
        1000,
        3,
        now(),
        'actor',
        'opening',
        CASE
          WHEN n > 0 THEN 'subject-' || n
        END,
        now(),
        current_date,
        0
      FROM
        generate_series(0, $1::int) AS numbered (n)
    `,
    [count],
  );
  await old.admin.query('set session_replication_role = origin');
  return old;
}

test('USG-318 the migration copies the subject of every operation that has one', async () => {
  const old = await createOldDatabase(2);
  try {
    await old.migrate();

    assert.deepEqual(
      await rows(
        old.admin,
        `
          SELECT
            task_key,
            subject_id
          FROM
            usage_operation
          ORDER BY
            task_key
        `,
      ),
      [
        { task_key: 'task/0', subject_id: null },
        { task_key: 'task/1', subject_id: 'subject-1' },
        { task_key: 'task/2', subject_id: 'subject-2' },
      ],
    );
  } finally {
    await old.close();
  }
});

test('USG-318 with more than 100,000 subjects the migration refuses and changes nothing', async () => {
  const old = await createOldDatabase(100_001);
  try {
    await assert.rejects(old.migrate());

    assert.deepEqual(
      await rows(
        old.admin,
        `
          SELECT
            column_name
          FROM
            information_schema.columns
          WHERE
            table_name = 'usage_operation'
            AND column_name = 'subject_id'
        `,
      ),
      [],
    );
  } finally {
    await old.close();
  }
}, 60_000);
