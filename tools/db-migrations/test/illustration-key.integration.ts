// Specification test of the change of the illustration record's key (migration 0050) on a real
// PostgreSQL. The database before it is the history through 0049, with illustrations written as a
// superuser with triggers and foreign keys off.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  HISTORY,
  clone,
  createBase,
  insert,
  migrate,
  teardown,
  withClient,
  type Clone,
  type Row,
} from './text-store-fixture.ts';

const record = (storyId: string, passage: number): Row => ({
  id: randomUUID(),
  story_id: storyId,
  passage_number: passage,
  actor_id: 'actor',
  job_id: randomUUID(),
});

const RECORDS = `SELECT * FROM story_illustration ORDER BY id`;

let storyId: string;
let target: Clone;
let before: Row[];

async function readRecords(): Promise<Row[]> {
  return withClient(
    target.superUrl,
    async (client) => (await client.query<Row>(RECORDS)).rows,
  );
}

/** Inserts past the key to the job, which is not in question here, and takes all of it back. */
async function refusesRecord(row: Row, constraint: string): Promise<void> {
  await withClient(target.superUrl, async (client) => {
    await client.query('BEGIN');
    await client.query(
      'ALTER TABLE story_illustration DROP CONSTRAINT story_illustration_job_id_fkey',
    );
    // The record names offer 1, which the passage under test does not have either.
    await client.query(
      'ALTER TABLE story_illustration DROP CONSTRAINT story_illustration_offer_fkey',
    );
    await assert.rejects(
      insert(client, 'story_illustration', { ...row, offer_number: 1 }),
      (error: unknown) =>
        Reflect.get(Object(error), 'constraint') === constraint,
    );
    await client.query('ROLLBACK');
  });
}

beforeAll(async () => {
  storyId = await createBase('0049_tool_call_turn', async (client) => {
    await client.query('SET session_replication_role = replica');
    const id = randomUUID();
    await insert(client, 'story', {
      id,
      title: 'Story',
      lifecycle: 'active',
      managed_collection_id: randomUUID(),
      current_configuration_revision: 1,
    });
    // The migration of C3 moves the pictures of published passages only (IL-41).
    for (const number of [1, 2]) {
      await insert(client, 'story_passage', {
        story_id: id,
        number,
        title: 'Passage',
        text_id: randomUUID(),
        options: '[]',
        profile_revision: 1,
        at_hand: '[]',
        step_id: randomUUID(),
      });
    }
    await insert(client, 'story_illustration', record(id, 1));
    await insert(client, 'story_illustration', record(id, 2));
    return id;
  });
  target = await clone('illustration_key');
  before = await readRecords();
  await migrate(target, HISTORY);
});

afterAll(teardown);

test('MIG-17 every illustration record is kept as it was', async () => {
  assert.equal(before.length, 2);
  // A later migration adds the number of an offer, and another gives these the offer 1 (IL-40).
  assert.deepEqual(
    await readRecords(),
    before.map((row) => ({ ...row, offer_number: 1 })),
  );
});

test('IL-16 a record of a story that does not exist is refused', async () => {
  await refusesRecord(
    record(randomUUID(), 1),
    'story_illustration_story_id_fkey',
  );
});

test('IL-16 a record of a passage number under 1 is refused', async () => {
  await refusesRecord(
    record(storyId, 0),
    'story_illustration_passage_number_check',
  );
});
