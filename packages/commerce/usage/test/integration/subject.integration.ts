// The subject of an operation, kept in its own column while the release before still names the old
// one (USG-317, USG-318). Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { findOperation, openOperation } from '../fixtures/funded.js';
import { rows } from '../fixtures/provisional.js';
import {
  defaultAllocations,
  fundedAccount,
  operationIdOf,
  run,
  tomorrow,
} from '../fixtures/usage.js';

/** The history before the column of the subject. */
const BEFORE = '0075_storyteller_erasure';

let current: TestDatabase;

beforeAll(async () => {
  current = await createTestDatabase();
});

afterAll(async () => {
  await current.close();
});

/** An opening of a new task, to be repeated with the same or another subject. */
async function prepareOpening() {
  const { accountId } = await fundedAccount(current);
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
    run(current.db, (tx, fin) =>
      openOperation(tx, fin, { ...input, subjectId }),
    );
}

async function readSubject(operationId: string) {
  return (await findOperation(current.db, { operationId }))?.subjectId;
}

test('USG-317 USG-11 USG-121 an operation that the release before opened is recognised by its subject, and reports it', async () => {
  const open = await prepareOpening();
  const operationId = operationIdOf(await open('subject-1'));
  // The release before names only the old column.
  await current.admin.query(
    `
      UPDATE usage_operation
      SET
        subject_id = NULL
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

test('USG-317 USG-114 a new operation is written where the release before reads its subject', async () => {
  const open = await prepareOpening();
  const operationId = operationIdOf(await open('subject-1'));

  assert.equal(await readSubject(operationId), 'subject-1');
  assert.deepEqual(
    await rows(
      current.admin,
      `
        SELECT
          story_id,
          subject_id
        FROM
          usage_operation
        WHERE
          id = $1
      `,
      [operationId],
    ),
    [{ story_id: 'subject-1', subject_id: 'subject-1' }],
  );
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
