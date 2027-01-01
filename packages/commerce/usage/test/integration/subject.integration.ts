// The subject of an operation (USG-317) and the migrations that moved it to its column and dropped the
// old one (USG-318, USG-325). Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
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
/** The history before the subjects are copied again. */
const BEFORE_SECOND_COPY = '0079_usage_held_column_goes';
/** The last migration before the old column is dropped. */
const BEFORE_DROP = '0080_usage_subject_copied_again';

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

/** Whether the operations still have the column that the subject was in before. */
async function hasOldColumn(on: TestDatabase): Promise<boolean> {
  const found = await rows(
    on.admin,
    `
      SELECT
        column_name
      FROM
        information_schema.columns
      WHERE
        table_schema = 'public'
        AND table_name = 'usage_operation'
        AND column_name = 'story_id'
    `,
  );
  return found.length > 0;
}

test('USG-317 USG-11 USG-121 without the old column an operation is opened, repeated, moved on and read with its subject', async () => {
  assert.equal(await hasOldColumn(current), false);
  const open = await prepareOpening();
  const operationId = operationIdOf(await open('subject-1'));

  assert.deepEqual(await open('subject-1'), { kind: 'existing', operationId });
  assert.deepEqual(await open('subject-2'), { kind: 'conflict' });
  assert.deepEqual(await open(null), { kind: 'conflict' });
  await run(current.db, (tx, fin) =>
    bindExecution(tx, fin, { operationId, execution: 'exec-1' }),
  );
  const attemptId = await authorized(current.db, operationId, 300n);
  const settled = await run(current.db, (tx, fin) =>
    settleAttempt(tx, fin, {
      attemptId,
      outcome: { costUsd: '0.00004', effectId: null, basis: 'estimated' },
    }),
  );
  assert.equal(settled.kind, 'settled');
  const closed = await run(current.db, (tx, fin) =>
    closeOperation(tx, fin, {
      operationId,
      execution: 'exec-1',
      outcome: 'delivered',
    }),
  );
  assert.equal(closed.kind, 'closed');
  assert.equal(await readSubject(operationId), 'subject-1');
});

/**
 * A database of an earlier history, holding `count` operations that only the old column names, and
 * one each with the subject in both columns, in the new one alone, and with none.
 */
async function createWithBothColumns(
  upTo: string,
  count: number,
): Promise<TestDatabase> {
  const old = await createTestDatabase({ upTo });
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

test('USG-318 the second copy takes what only the old column names, and nothing else changes', async () => {
  const old = await createWithBothColumns(BEFORE_SECOND_COPY, 2);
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

test('USG-318 with more than 100,000 subjects left to copy the second copy refuses and changes nothing', async () => {
  const old = await createWithBothColumns(BEFORE_SECOND_COPY, 100_001);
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

test('USG-325 while a subject is only in the old column the migration that drops it refuses and changes nothing', async () => {
  const old = await createWithBothColumns(BEFORE_DROP, 1);
  try {
    await assert.rejects(old.migrate());

    assert.equal(await hasOldColumn(old), true);
  } finally {
    await old.close();
  }
});

test('USG-325 with every subject in its own column the old column is dropped and the subjects stay', async () => {
  const old = await createWithBothColumns(BEFORE_DROP, 0);
  try {
    await old.migrate();

    assert.equal(await hasOldColumn(old), false);
    assert.deepEqual(await listSubjects(old), [
      { task_key: 'task/both', subject_id: 'subject-both' },
      { task_key: 'task/new', subject_id: 'subject-new' },
      { task_key: 'task/none', subject_id: null },
    ]);
  } finally {
    await old.close();
  }
});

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
