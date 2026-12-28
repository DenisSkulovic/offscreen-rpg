// How PostgreSQL reads a page of a member's stories, for a member of very many. It protects the
// system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createStoryServices } from '../../src/index.js';

const alice = { userId: 'alice' };
const PAGE = 20;

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string | undefined;
  'Scan Direction'?: string | undefined;
  'Index Cond'?: string | undefined;
  'Actual Rows': number;
  'Rows Removed by Filter'?: number | undefined;
  Plans?: PlanNode[] | undefined;
}
const nodeSchema: z.ZodType<PlanNode> = z.object({
  'Node Type': z.string(),
  'Relation Name': z.string().optional(),
  'Scan Direction': z.string().optional(),
  'Index Cond': z.string().optional(),
  'Actual Rows': z.number(),
  'Rows Removed by Filter': z.number().optional(),
  Plans: z.lazy(() => z.array(nodeSchema)).optional(),
});
const explainSchema = z.tuple([
  z.object({ 'QUERY PLAN': z.tuple([z.object({ Plan: nodeSchema })]) }),
]);

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seed();
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/**
 * Alice takes part in 20,000 stories and may not read the newest 5,000 of them; a thousand others
 * take part in 20 each. Triggers are off so that the stories need no Library.
 */
async function seed() {
  await fx.admin.query(`
    SET session_replication_role = replica;

    CREATE TEMPORARY TABLE seeded AS
    SELECT
      gen_random_uuid() AS story_id,
      number
    FROM
      generate_series(1, 40000) AS number;

    INSERT INTO
      story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
    SELECT
      story_id,
      'A story',
      'active',
      gen_random_uuid(),
      1
    FROM
      seeded;

    INSERT INTO
      story_member (id, story_id, user_id, can_admin, can_read, can_play, created_at)
    SELECT
      gen_random_uuid(),
      story_id,
      CASE
        WHEN number <= 20000 THEN 'alice'
        ELSE 'other-' || (number % 1000)
      END,
      FALSE,
      number <= 15000
      OR number > 20000,
      TRUE,
      -- Three in a row begin at one moment, so that the story id has to break ties.
      timestamptz '2026-01-01' + (number / 3) * interval '1 second'
    FROM
      seeded;

    SET session_replication_role = origin;

    ANALYZE story, story_member;
  `);
}

/** The one statement `run` sends, with its values. */
async function statementOf<R>(db: Db, run: () => Promise<R>) {
  const queries: { mock: { calls: unknown[][] } }[] = [];
  const watch = (client: PoolClient) => {
    queries.push(vi.spyOn(client, 'query'));
  };
  db.$client.on('acquire', watch);
  const result = await run();
  db.$client.off('acquire', watch);
  const sent = [];
  for (const [config, values] of queries.flatMap(({ mock }) => mock.calls)) {
    const text: unknown = Reflect.get(Object(config), 'text');
    if (typeof text === 'string' && Array.isArray(values)) {
      sent.push({ text, values });
    }
  }
  vi.restoreAllMocks();
  const [only, ...rest] = sent;
  assert.ok(only && rest.length === 0, `${String(sent.length)} statements`);
  return { ...only, result };
}

const nodesOf = (node: PlanNode): PlanNode[] => [
  node,
  ...(node.Plans ?? []).flatMap(nodesOf),
];

/** One page as the service reads it, and how PostgreSQL ran its statement. */
async function page(cursor?: string) {
  const { text, values, result } = await statementOf(fx.db, () =>
    createStoryServices().stories.listForMember(fx.db, alice, { cursor }),
  );
  assert.equal(result.kind, 'ok');
  const explained = await fx.admin.query(
    `EXPLAIN (ANALYZE, FORMAT JSON) ${text}`,
    values,
  );
  const [row] = explainSchema.parse(explained.rows);
  const nodes = nodesOf(row['QUERY PLAN'][0].Plan);
  return { result, nodes, plan: JSON.stringify(row['QUERY PLAN'], null, 1) };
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
function assertReadInOrder({ nodes, plan }: Awaited<ReturnType<typeof page>>) {
  assert.ok(
    !nodes.some((node) => node['Node Type'].includes('Sort')),
    `the plan sorts: ${plan}`,
  );
  const members = nodes.find(
    (node) => node['Relation Name'] === 'story_member',
  );
  assert.ok(members, plan);
  assert.match(members['Node Type'], /^Index( Only)? Scan$/, plan);
  assert.equal(members['Scan Direction'], 'Backward', plan);
  assert.equal(members['Rows Removed by Filter'] ?? 0, 0, plan);
  // One more than the page shows, which says that another page follows.
  assert.equal(members['Actual Rows'], PAGE + 1, plan);
  const stories = nodes.find((node) => node['Relation Name'] === 'story');
  assert.ok(stories, plan);
  assert.match(stories['Node Type'], /^Index( Only)? Scan$/, plan);
  return members;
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
  const members = assertReadInOrder(later);
  assert.match(members['Index Cond'] ?? '', /ROW\(created_at, story_id\) </);
});
