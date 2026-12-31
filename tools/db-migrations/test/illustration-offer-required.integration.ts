// Specification test of migration 0073, after which every picture has the number of an offer (IL-42),
// on a real PostgreSQL. The database before it is the history through 0072, with illustrations written
// as a superuser with triggers and foreign keys off.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  HISTORY,
  clone,
  createBase,
  insert,
  insertStory,
  legacy,
  migrate,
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

const offer = (passage: number, number: number, more: Row = {}): Row => ({
  story_id: storyId,
  passage_number: passage,
  number,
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
const OFFERS = `SELECT passage_number, number, prompt
  FROM story_illustration_offer ORDER BY passage_number, number`;

let target: Clone;
let before: Row[];

beforeAll(async () => {
  await createBase('0072_picture_offers_backfill', async (client) => {
    await client.query('SET session_replication_role = replica');
    await insertStory(client, storyId);
    for (const number of [1, 2, 3]) {
      await insert(client, 'story_passage', passage(number));
    }
    // Passage 1 got its offer from 0072, and a picture of it was ordered too late for a number.
    await insert(client, 'story_illustration_offer', offer(1, 1));
    await insert(client, 'story_illustration', record(1, { offer_number: 1 }));
    await insert(client, 'story_illustration', record(1, { state: 'failed' }));
    // Passage 2 was asked for by passage only after 0072.
    await insert(client, 'story_illustration', record(2, { state: 'pending' }));
    // Passage 3 has a written offer and a picture of it.
    await insert(
      client,
      'story_illustration_offer',
      offer(3, 2, { prompt: 'Draw the road.' }),
    );
    await insert(client, 'story_illustration', record(3, { offer_number: 2 }));
  });
  target = await clone('picture_offer_required');
  before = await rowsOf(target, RECORDS);
  await migrate(target, HISTORY);
});

afterAll(teardown);

test('IL-42 a picture without a number gets offer 1 of its passage, made where there is none; nothing else changes', async () => {
  assert.deepEqual(await rowsOf(target, OFFERS), [
    { passage_number: 1, number: 1, prompt: null },
    { passage_number: 2, number: 1, prompt: null },
    { passage_number: 3, number: 2, prompt: 'Draw the road.' },
  ]);
  assert.deepEqual(
    await rowsOf(target, RECORDS),
    before.map((row) => ({
      ...row,
      offer_number: row.passage_number === 3 ? 2 : 1,
    })),
  );
});

test('IL-42 the database then refuses a picture without the number of an offer', async () => {
  await assert.rejects(
    legacy(target, async (client) => {
      await insert(client, 'story_illustration', record(2));
    }),
    (error: unknown) => Reflect.get(Object(error), 'code') === '23502',
  );
});
