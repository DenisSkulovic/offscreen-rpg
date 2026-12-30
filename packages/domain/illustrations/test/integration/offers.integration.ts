// Specification of the package's reads and writes of offers on a real PostgreSQL: the one write in the
// caller's transaction, the erasure, and the reads of the pictures of offers (IL-6, IL-26, IL-32, IL-33,
// IL-35, IL-36, IL-46). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, it } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { fakeUsage } from '@offscreen/usage/testing';
import { createIllustrationServices } from '../../src/index.js';
import { OfferRepository } from '../../src/offers/offer.repository.js';
import { IllustrationRepository } from '../../src/records/illustration.repository.js';

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
});
afterAll(async () => {
  // `beforeAll` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

function services() {
  const unused = () => assert.fail('nothing is ordered here');
  return createIllustrationServices({
    db: fx.db,
    clock: () => new Date(),
    operations: fakeUsage().services.operations,
    imageJobs: {
      quote: unused,
      open: unused,
      read: unused,
      startPending: unused,
      queueDisposals: () => Promise.resolve(),
    },
    routes: {},
  });
}

/** Rows of other packages, and records without their image jobs, are written past their keys. */
async function seed(sql: string, values: unknown[] = []): Promise<void> {
  await fx.admin.query('SET session_replication_role = replica');
  await fx.admin.query(sql, values);
  await fx.admin.query('SET session_replication_role = origin');
}

async function story(): Promise<string> {
  const id = randomUUID();
  await seed(
    `
      INSERT INTO
        story (
          id,
          title,
          lifecycle,
          managed_collection_id,
          current_configuration_revision
        )
      VALUES
        ($1, 'Story', 'active', $2, 1)
    `,
    [id, randomUUID()],
  );
  return id;
}

const PICTURES = [
  { place: 0, shape: 'square', title: 'A', description: 'B', prompt: 'one' },
  { prompt: 'two' },
];

async function save(storyId: string, passage = 1): Promise<void> {
  const { offers } = services();
  await fx.db.transaction((tx) =>
    offers.save(tx, { storyId, passage }, offers.read(PICTURES, 2)),
  );
}

async function offersOf(storyId: string) {
  const { rows } = await fx.admin.query<Record<string, unknown>>(
    `
      SELECT
        passage_number,
        "number",
        place,
        shape,
        title,
        description,
        prompt
      FROM
        story_illustration_offer
      WHERE
        story_id = $1
      ORDER BY
        passage_number,
        "number"
    `,
    [storyId],
  );
  return rows;
}

/** A record of an illustration, asked for so many minutes ago; answers its id and its job's. */
async function illustrate(
  storyId: string,
  offer: number | null,
  state: string,
  minutesAgo = 0,
) {
  const record = { id: randomUUID(), jobId: randomUUID() };
  await seed(
    `
      INSERT INTO
        story_illustration (
          id,
          story_id,
          passage_number,
          offer_number,
          actor_id,
          job_id,
          state,
          created_at
        )
      VALUES
        (
          $1,
          $2,
          1,
          $3,
          'actor',
          $4,
          $5,
          now() - make_interval(mins => $6)
        )
    `,
    [record.id, storyId, offer, record.jobId, state, minutesAgo],
  );
  return record;
}

/** The image job of a shown illustration, with the digest of its image. */
async function deliver(jobId: string, digest: string): Promise<void> {
  await seed(
    `
      INSERT INTO
        model_image_job (
          id,
          operation_id,
          consumer,
          subject,
          route,
          state,
          deadline,
          content_type,
          width,
          height,
          byte_size,
          image_sha256
        )
      VALUES
        (
          $1,
          $2,
          'story-illustration',
          'subject',
          'scripted',
          'delivered',
          now(),
          'image/png',
          8,
          6,
          1,
          $3
        )
    `,
    [jobId, randomUUID(), digest],
  );
}

const repository = () => new IllustrationRepository(fx.db, () => new Date());

it('IL-26 the offers of a passage are saved with all they say, and only if the caller’s transaction commits', async () => {
  const storyId = await story();
  const { offers } = services();
  await assert.rejects(
    fx.db.transaction(async (tx) => {
      await offers.save(tx, { storyId, passage: 1 }, offers.read(PICTURES, 2));
      throw new Error('the publication failed');
    }),
    /the publication failed/u,
  );
  assert.deepEqual(await offersOf(storyId), []);

  await save(storyId);

  assert.deepEqual(await offersOf(storyId), [
    {
      passage_number: 1,
      number: 1,
      place: 0,
      shape: 'square',
      title: 'A',
      description: 'B',
      prompt: 'one',
    },
    {
      passage_number: 1,
      number: 2,
      place: 2,
      shape: 'landscape',
      title: 'Picture',
      description: 'Picture',
      prompt: 'two',
    },
  ]);
});

it('IL-32 IL-33 the offers of a passage are read back by their numbers, and a prompt by its number', async () => {
  const storyId = await story();
  await save(storyId);
  await save(storyId, 2);
  const offers = new OfferRepository(fx.db);

  const listed = await fx.db.transaction((tx) => offers.list(tx, storyId, 1));

  assert.deepEqual(
    listed.map(({ number, prompt }) => [number, prompt]),
    [
      [1, 'one'],
      [2, 'two'],
    ],
  );
  assert.equal(await offers.findPrompt(storyId, 1, 2), 'two');
  assert.equal(await offers.findPrompt(storyId, 1, 3), undefined);
});

it('IL-6 IL-33 IL-35 IL-46 the newest illustration of each offer, the shown image of one and the count of shown ones are read by index', async () => {
  const storyId = await story();
  await save(storyId);
  await save(storyId, 2);
  await illustrate(storyId, 1, 'failed', 2);
  const newest = await illustrate(storyId, 1, 'shown', 1);
  const other = await illustrate(storyId, 2, 'failed');
  const byPassage = await illustrate(storyId, null, 'shown');
  await deliver(newest.jobId, 'a'.repeat(64));
  await deliver(byPassage.jobId, 'b'.repeat(64));
  // Illustrations of very many other stories, so that the plan is the one of a grown table.
  await seed(`
    INSERT INTO
      story_illustration (
        id,
        story_id,
        passage_number,
        offer_number,
        actor_id,
        job_id,
        state
      )
    SELECT
      gen_random_uuid(),
      gen_random_uuid(),
      1,
      1,
      'actor',
      gen_random_uuid(),
      'shown'
    FROM
      generate_series(1, 20000)
  `);
  await fx.admin.query('ANALYZE story_illustration');

  const { result, plans } = await fx.planQueries((db) =>
    db.transaction(async (tx) => ({
      attempts: await repository().findAttempts(tx, storyId, 1),
      counts: await repository().countShown(tx, storyId, [1, 2, 3]),
    })),
  );

  assert.deepEqual(
    result.attempts.map(({ offer, id, state }) => [offer, id, state]),
    [
      [1, newest.id, 'shown'],
      [2, other.id, 'failed'],
    ],
  );
  assert.deepEqual(
    result.counts.toSorted((a, b) => a.passage - b.passage),
    [
      { passage: 1, shown: 1 },
      { passage: 2, shown: 0 },
    ],
  );
  const reads = plans
    .flatMap((plan) => plan.reads)
    .filter(({ table }) => table === 'story_illustration');
  assert.ok(
    reads.length === 2 && reads.every(({ index }) => index !== null),
    plans.map((plan) => plan.text).join('\n'),
  );
  await fx.db.transaction(async (tx) => {
    assert.deepEqual(await repository().findShown(tx, storyId, 1, 1), {
      jobId: newest.jobId,
      digest: 'a'.repeat(64),
    });
    assert.equal(await repository().findShown(tx, storyId, 1, 2), undefined);
    assert.equal(
      (await repository().findShown(tx, storyId, 1))?.jobId,
      byPassage.jobId,
    );
  });
});

it('IL-36 erasing a story deletes its illustrations and then its offers, of that story only, by the key', async () => {
  const erased = await story();
  const kept = await story();
  await save(erased);
  await save(kept);
  await illustrate(erased, 1, 'pending');
  // Offers of very many other stories, so that the plan is the one of a grown table.
  await seed(`
    INSERT INTO
      story_illustration_offer (story_id, passage_number, "number")
    SELECT
      gen_random_uuid(),
      1,
      1
    FROM
      generate_series(1, 20000)
  `);
  await fx.admin.query('ANALYZE story_illustration_offer');

  const { plans } = await fx.planQueries((db) =>
    db.transaction((tx) => services().records.eraseScope(tx, erased)),
  );

  assert.deepEqual(await offersOf(erased), []);
  assert.equal((await offersOf(kept)).length, 2);
  const reads = plans
    .flatMap((plan) => plan.reads)
    .filter(({ table }) => table === 'story_illustration_offer');
  assert.deepEqual(
    reads.map(({ index }) => index),
    ['story_illustration_offer_pkey'],
  );
});
