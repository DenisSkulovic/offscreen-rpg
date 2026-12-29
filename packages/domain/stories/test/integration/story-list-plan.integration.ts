// How PostgreSQL reads a page of a member's stories, for a member of very many. It protects the
// system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import { z } from 'zod';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createStoryServices } from '../../src/index.js';
import { seedMemberships } from '../fixtures/memberships.js';

const alice = { userId: 'alice' };
const PAGE = 20;
/** One more than the page shows, which says that another page follows. */
const READ = PAGE + 1;
/** Far above what a page needs and far below what reading every membership takes. */
const PAGES = 200;

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedMemberships(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** One page as the service reads it, and the plan of its one statement. */
async function page(cursor?: string) {
  const { result, plans } = await fx.planQueries((db) =>
    createStoryServices().stories.listForMember(db, alice, { cursor }),
  );
  assert.equal(result.kind, 'ok');
  const [plan, ...others] = plans;
  assert.ok(plan && others.length === 0, `${String(plans.length)} statements`);
  return { result, plan };
}

/** The ids of the member's newest readable stories, selected directly. */
async function newestReadable(limit: number) {
  const { rows } = await fx.admin.query(
    `
      SELECT
        story_id,
        created_at
      FROM
        story_member
      WHERE
        user_id = $1
        AND can_read
      ORDER BY
        created_at DESC,
        story_id DESC
      LIMIT
        $2
    `,
    [alice.userId, limit],
  );
  return z
    .array(z.object({ story_id: z.string(), created_at: z.date() }))
    .parse(rows);
}

/**
 * The memberships come off an index in the list's order, no more of them than the page takes, and
 * their stories are looked up one by one.
 */
function assertReadInOrder({ plan }: Awaited<ReturnType<typeof page>>) {
  assert.deepEqual(
    plan.reads,
    [
      {
        table: 'story_member',
        index: 'story_member_user_id_can_read_created_at_story_id_idx',
        rows: READ,
      },
      { table: 'story', index: 'story_pkey', rows: READ },
    ],
    plan.text,
  );
  assert.equal(plan.sorts, false, plan.text);
  assert.ok(plan.pages < PAGES, plan.text);
}

test('STY-28 STY-P10 the first page of very many memberships is read in the order of the list, without a sort', async () => {
  const first = await page();

  assert.equal(first.result.items.length, PAGE);
  assertReadInOrder(first);
});

test('STY-28 STY-63 a later page starts at its cursor in the same order, without a sort', async () => {
  const first = await page();
  const cursor = first.result.nextCursor;
  assert.ok(cursor);

  const later = await page(cursor);

  const newest = await newestReadable(2 * PAGE);
  // The page boundary falls among memberships of one moment.
  assert.deepEqual(newest[PAGE - 1]?.created_at, newest[PAGE]?.created_at);
  assert.deepEqual(
    [...first.result.items, ...later.result.items].map((item) => item.storyId),
    newest.map((row) => row.story_id),
  );
  assertReadInOrder(later);
});
