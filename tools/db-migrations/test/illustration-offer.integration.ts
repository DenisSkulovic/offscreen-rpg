// Specification of migration 0066 on a real PostgreSQL: what it keeps of offers and of the illustrations that name them: the one
// write in the caller's transaction, the grants of the application role, the refusals of the keys and
// checks, and the erasure (IL-26, IL-36, IL-44, IL-45). Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, it } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { fakeUsage } from '@offscreen/usage/testing';
import { createIllustrationServices } from '@offscreen/illustrations';

let fx: TestDatabase;

beforeAll(async () => {
  fx = await createTestDatabase();
  // The image job of a record is Image Jobs' and is not in question here.
  await fx.admin.query(
    'ALTER TABLE story_illustration DROP CONSTRAINT story_illustration_job_id_fkey',
  );
});
afterAll(async () => {
  // `beforeAll` may have failed: then there is nothing to close.
  const made: { fx?: TestDatabase } = { fx };
  await made.fx?.close();
});

function services() {
  const unused = () => assert.fail('an offer orders nothing');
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

async function story(): Promise<string> {
  const id = randomUUID();
  await fx.admin.query('SET session_replication_role = replica');
  await fx.admin.query(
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
  await fx.admin.query('SET session_replication_role = origin');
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

/** A record of an illustration as the application's login writes it. */
const illustrate = (storyId: string, offer: number | null, state = 'pending') =>
  fx.db.$client.query(
    `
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
      VALUES
        ($1, $2, 1, $3, 'actor', $4, $5)
    `,
    [randomUUID(), storyId, offer, randomUUID(), state],
  );

const refusedBy = (constraint: string) => (error: unknown) =>
  Reflect.get(Object(error), 'constraint') === constraint;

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

it('IL-26 the offers of a passage are saved once, and the application’s login cannot change them', async () => {
  const storyId = await story();
  await save(storyId);

  await assert.rejects(save(storyId));
  await assert.rejects(
    fx.db.$client.query(
      `
        UPDATE story_illustration_offer
        SET
          prompt = 'another'
        WHERE
          story_id = $1
      `,
      [storyId],
    ),
    (error: unknown) => Reflect.get(Object(error), 'code') === '42501',
  );
});

it.each([
  ['a number under 1', 0, 1, 'story_illustration_offer_number_check'],
  ['a number above 8', 9, 1, 'story_illustration_offer_number_check'],
  ['a passage under 1', 1, 0, 'story_illustration_offer_passage_number_check'],
])('IL-44 the database refuses %s', async (_name, number, passage, check) => {
  await assert.rejects(
    fx.db.$client.query(
      `
        INSERT INTO
          story_illustration_offer (story_id, passage_number, "number")
        VALUES
          ($1, $2, $3)
      `,
      [await story(), passage, number],
    ),
    refusedBy(check),
  );
});

it('IL-44 the database refuses a second offer of a number, and one of a story that does not exist', async () => {
  const storyId = await story();
  await save(storyId);

  await assert.rejects(
    save(storyId),
    (error: unknown) =>
      Reflect.get(Object(Reflect.get(Object(error), 'cause')), 'constraint') ===
      'story_illustration_offer_pkey',
  );
  await assert.rejects(
    save(randomUUID()),
    (error: unknown) =>
      Reflect.get(Object(Reflect.get(Object(error), 'cause')), 'constraint') ===
      'story_illustration_offer_story_id_fkey',
  );
});

it('IL-45 the database allows one live illustration for each offer, of an offer that exists', async () => {
  const storyId = await story();
  await save(storyId);
  await illustrate(storyId, 1, 'failed');
  await illustrate(storyId, 1);
  await illustrate(storyId, 2, 'shown');
  await illustrate(storyId, null);

  await assert.rejects(
    illustrate(storyId, 1),
    refusedBy('story_illustration_live_offer_idx'),
  );
  await assert.rejects(
    illustrate(storyId, null),
    refusedBy('story_illustration_live_passage_idx'),
  );
  await assert.rejects(
    illustrate(storyId, 3),
    refusedBy('story_illustration_offer_fkey'),
  );
});

it('IL-36 erasing a story deletes its illustrations and then its offers, of that story only, by the key', async () => {
  const erased = await story();
  const kept = await story();
  await save(erased);
  await save(kept);
  await illustrate(erased, 1);
  // Offers of very many other stories, so that the plan is the one of a grown table.
  await fx.admin.query('SET session_replication_role = replica');
  await fx.admin.query(`
    INSERT INTO
      story_illustration_offer (story_id, passage_number, "number")
    SELECT
      gen_random_uuid(),
      1,
      1
    FROM
      generate_series(1, 20000)
  `);
  await fx.admin.query('SET session_replication_role = origin');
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
