// How PostgreSQL finds the unfinished attempts, of all stories and of one, among very many (SP-165).
// It protects the system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { AttemptRepository } from '../../src/attempts/attempt.repository.js';
import { BUSY_STORY, seedAttemptVolume } from '../fixtures/attempt-volume.js';

const BATCH = 50;
/** Far above what a few rows need and far below what reading a whole table takes. */
const PAGES = 100;

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedAttemptVolume(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** What one repository call returns in a transaction, and the plan of its one statement. */
async function planOf<R>(
  run: (attempts: AttemptRepository, tx: Tx) => Promise<R>,
) {
  const { result, plans } = await fx.planQueries((db) =>
    db.transaction((tx) =>
      run(new AttemptRepository(db, () => new Date()), tx),
    ),
  );
  const [plan, ...others] = plans;
  assert.ok(plan && others.length === 0, `${String(plans.length)} statements`);
  return { result, plan };
}

test('SP-116 SP-165 the attempts to recover are read off their index in its order', async () => {
  const { result, plan } = await planOf((attempts) =>
    attempts.listUnfinished(BATCH),
  );

  assert.equal(result.length, BATCH);
  assert.deepEqual(
    plan.reads,
    [
      {
        table: 'story_attempt',
        index: 'story_attempt_recovery_idx',
        rows: BATCH,
      },
    ],
    plan.text,
  );
  assert.equal(plan.sorts, false, plan.text);
  assert.ok(plan.pages < PAGES, plan.text);
});

/** The two unfinished attempts of the story, and none of its ended ones or of another story. */
const unfinishedOfTheStory = [
  {
    table: 'story_attempt',
    index: 'story_attempt_one_non_final_idx',
    rows: 2,
  },
];

test('SP-131 SP-165 the running attempts of a story to cancel are found by the story', async () => {
  const { plan } = await planOf((attempts, tx) =>
    attempts.requestCancellation(tx, BUSY_STORY),
  );

  assert.deepEqual(plan.reads, unfinishedOfTheStory, plan.text);
  assert.ok(plan.pages < PAGES, plan.text);
});

test('SP-131 SP-165 the attempts of a story that nothing runs are found by the story', async () => {
  const { result, plan } = await planOf((attempts, tx) =>
    attempts.failNotRunning(tx, BUSY_STORY),
  );

  assert.equal(result.length, 1);
  assert.deepEqual(plan.reads, unfinishedOfTheStory, plan.text);
  assert.ok(plan.pages < PAGES, plan.text);
});
