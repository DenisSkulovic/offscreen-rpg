// How PostgreSQL reads the passages and the illustrations of a story among very many (SP-165). It
// protects the system invariant that no request is served by an unbounded read
// (docs/system/performance-and-capacity.md). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, test } from 'vitest';
import type { Db, Tx } from '@offscreen/db';
import { fakeUsage } from '@offscreen/usage/testing';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createIllustrationServices } from '@offscreen/illustrations';
import { StoryReadingRepository } from '../../src/reading/story-reading.repository.js';
import { StepAdmissionRepository } from '../../src/steps/admission/step-admission.repository.js';
import {
  LONG_STORY,
  LONG_STORY_PASSAGES,
  seedReadingVolume,
} from '../fixtures/reading-volume.js';

const PAGE = 21;
/** Far above what a few rows need and far below what reading a whole table takes. */
const PAGES = 50;

const passages = new StoryReadingRepository();

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  await seedReadingVolume(fx.admin);
});
afterAll(async () => {
  // `before` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

/** What one repository call returns in a transaction, and the plan of its one statement. */
async function planOf<R>(run: (tx: Tx, db: Db) => Promise<R>) {
  const { result, plans } = await fx.planQueries((db) =>
    db.transaction((tx) => run(tx, db)),
  );
  const [plan, ...others] = plans;
  assert.ok(plan && others.length === 0, `${String(plans.length)} statements`);
  return { result, plan };
}

test.each([
  [
    'the current passage as a reader sees it',
    1,
    async (tx: Tx) => [await passages.findLatestPassage(tx, LONG_STORY)],
  ],
  [
    'the passage a participant may choose on',
    1,
    (tx: Tx) =>
      new StepAdmissionRepository(() => new Date())
        .findLatestPassage(tx, LONG_STORY)
        .then((latest) => [latest]),
  ],
  [
    'a page from the newest',
    PAGE,
    (tx: Tx) => passages.listPassages(tx, LONG_STORY, undefined, PAGE),
  ],
  [
    'a later page',
    PAGE,
    (tx: Tx) => passages.listPassages(tx, LONG_STORY, 1500, PAGE),
  ],
])('SP-165 %s is read off the primary key', async (_name, rows, read) => {
  const { result, plan } = await planOf<readonly unknown[]>(read);

  assert.equal(result.length, rows);
  assert.deepEqual(
    plan.reads,
    [{ table: 'story_passage', index: 'story_passage_pkey', rows }],
    plan.text,
  );
  assert.equal(plan.sorts, false, plan.text);
  assert.ok(plan.pages < PAGES, plan.text);
});

/** The package's records, with image jobs that only offer a picture and take a disposal. */
const illustrations = (db: Db) =>
  createIllustrationServices({
    db,
    clock: () => new Date(),
    operations: fakeUsage().services.operations,
    imageJobs: {
      quote: () => ({
        quoteMicrousd: 1n,
        allocation: {
          source: 'image',
          provider: 'scripted',
          item: 'scripted/image',
          maxMicrousd: 1n,
        },
      }),
      open: () => Promise.reject(new Error('nothing is opened')),
      read: () => Promise.resolve('not_found'),
      startPending: () => Promise.resolve(),
      queueDisposals: () => Promise.resolve(),
    },
    routes: {},
  }).records;

test('IL-17 the newest illustration of a passage is read alone, without a sort', async () => {
  const { result, plans } = await fx.planQueries((db) =>
    db.transaction((tx) =>
      illustrations(db).find(tx, {
        storyId: LONG_STORY,
        passage: 1501,
        mode: 'scripted',
      }),
    ),
  );

  // Before it, the passage is asked for offers, which it has none of.
  const [offers, plan, ...others] = plans;
  assert.ok(offers && plan && others.length === 0, String(plans.length));
  assert.deepEqual(
    offers.reads.map(({ index }) => index),
    ['story_illustration_offer_pkey'],
    offers.text,
  );

  assert.equal(result?.state, 'shown');
  assert.deepEqual(
    plan.reads,
    [
      {
        table: 'story_illustration',
        index: 'story_illustration_story_id_passage_number_created_at_idx',
        rows: 1,
      },
      { table: 'model_image_job', index: 'model_image_job_pkey', rows: 1 },
    ],
    plan.text,
  );
  assert.equal(plan.sorts, false, plan.text);
  assert.ok(plan.pages < PAGES, plan.text);
});

test('IL-12 IL-17 the illustrations of a story to erase are found by the story', async () => {
  const held = 2 * (LONG_STORY_PASSAGES / 10);

  const { plans } = await fx.planQueries((db) =>
    db.transaction((tx) => illustrations(db).eraseScope(tx, LONG_STORY)),
  );

  // The offers are erased by a statement of their own, whose plan Illustrations proves.
  const [plan] = plans;
  assert.ok(plan, 'no statement');
  // Two indexes start with the story and serve this equally: the planner takes either.
  const [read, ...more] = plan.reads;
  assert.ok(read && more.length === 0, plan.text);
  assert.deepEqual([read.table, read.rows], ['story_illustration', held]);
  assert.match(
    read.index ?? '',
    /^story_illustration_story_(id_passage_number|passage_offer)_created_at_idx$/u,
    plan.text,
  );
});
