// Specification test of the offers that migration 0072 gives to pictures from before offers (IL-40,
// IL-41) on a real PostgreSQL. The database before it is the history through 0071, with illustrations
// written as a superuser with triggers and foreign keys off.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  HISTORY,
  clone,
  createBase,
  databaseMessage,
  insert,
  insertStory,
  legacy,
  migrate,
  scalar,
  teardown,
  withClient,
  type Clone,
  type Row,
} from './text-store-fixture.ts';

const storyId = randomUUID();

const record = (passage: number, more: Row = {}): Row => ({
  id: randomUUID(),
  story_id: storyId,
  passage_number: passage,
  actor_id: 'actor',
  job_id: randomUUID(),
  state: 'shown',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T10:00:00Z',
  ...more,
});

const passage = (number: number): Row => ({
  story_id: storyId,
  number,
  title: 'Passage',
  text_id: randomUUID(),
  options: '[]',
  profile_revision: 1,
  at_hand: '[]',
  step_id: randomUUID(),
});

const rowsOf = (target: Clone, text: string) =>
  withClient(
    target.superUrl,
    async (client) => (await client.query<Row>(text)).rows,
  );
const RECORDS = `SELECT * FROM story_illustration ORDER BY id`;
const OFFERS = `SELECT passage_number, number, place, shape, title, description, prompt
  FROM story_illustration_offer ORDER BY passage_number, number`;
const APPLIED = `SELECT count(*) AS v FROM drizzle.__drizzle_migrations`;

const NO_WORDS = {
  number: 1,
  place: null,
  shape: null,
  title: null,
  description: null,
  prompt: null,
};

beforeAll(async () => {
  await createBase('0071_erased_collection_mark', async (client) => {
    await client.query('SET session_replication_role = replica');
    await insertStory(client, storyId);
    for (const number of [1, 2, 3, 4]) {
      await insert(client, 'story_passage', passage(number));
    }
  });
});

afterAll(teardown);

test('IL-40 each passage with a picture from before gets offer 1 without words, and its pictures that number; nothing else changes', async () => {
  const target = await clone('picture_backfill');
  await legacy(target, async (client) => {
    await insert(client, 'story_illustration', record(1, { state: 'failed' }));
    await insert(client, 'story_illustration', record(1));
    await insert(client, 'story_illustration', record(2, { state: 'pending' }));
    // Passage 4 has a written offer and a picture of it, as C2 leaves them.
    await insert(client, 'story_illustration_offer', {
      story_id: storyId,
      passage_number: 4,
      number: 2,
      prompt: 'Draw the road.',
    });
    await insert(client, 'story_illustration', record(4, { offer_number: 2 }));
  });
  const before = await rowsOf(target, RECORDS);

  await migrate(target, HISTORY);

  assert.deepEqual(await rowsOf(target, OFFERS), [
    { passage_number: 1, ...NO_WORDS },
    { passage_number: 2, ...NO_WORDS },
    { passage_number: 4, ...NO_WORDS, number: 2, prompt: 'Draw the road.' },
  ]);
  assert.deepEqual(
    await rowsOf(target, RECORDS),
    before.map((row) => ({
      ...row,
      offer_number: row.passage_number === 4 ? 2 : 1,
    })),
  );
});

test('IL-41 a picture without its published passage stops the migration, which names its id and changes nothing', async () => {
  const target = await clone('picture_orphan');
  const orphan = record(9);
  await legacy(target, async (client) => {
    await insert(client, 'story_illustration', record(1));
    await insert(client, 'story_illustration', orphan);
  });

  await refusesAndKeeps(
    target,
    new RegExp(`no published passage: ${String(orphan.id)}`),
  );
});

test('IL-41 more than 100,000 passages that need an offer stop the migration, which says the count and changes nothing', async () => {
  const target = await clone('picture_many');
  await legacy(target, async (client) => {
    await client.query(
      `INSERT INTO story_illustration(id, story_id, passage_number, actor_id, job_id)
         SELECT gen_random_uuid(), $1, n, 'actor', gen_random_uuid()
           FROM generate_series(1, 100001) AS n`,
      [storyId],
    );
  });

  await refusesAndKeeps(target, /100001 passages/);
});

async function refusesAndKeeps(target: Clone, message: RegExp) {
  const applied = await scalar(target.superUrl, APPLIED);
  await assert.rejects(migrate(target, HISTORY), (error: unknown) => {
    assert.match(databaseMessage(error), message);
    return true;
  });
  assert.equal(await scalar(target.superUrl, APPLIED), applied);
  assert.deepEqual(await rowsOf(target, OFFERS), []);
  assert.equal(
    await scalar(
      target.superUrl,
      `SELECT count(*) AS v FROM story_illustration WHERE offer_number IS NOT NULL`,
    ),
    '0',
  );
}
