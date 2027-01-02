// Specification test of the second filling of the record of adopters (migration 0088) on a real
// PostgreSQL. The database before it is the history through 0087, with the references and the one
// record written as a superuser with triggers and foreign keys off.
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
  type Row,
} from './text-store-fixture.ts';

const collectionId = randomUUID();
const unrecorded = randomUUID();
const recorded = randomUUID();
const erased = randomUUID();

const reference = (storyId: string, revision: number): Row => ({
  story_id: storyId,
  configuration_revision: revision,
  collection_id: collectionId,
  edition: 4,
  alias: 'the-bell',
});

const record = (adopterId: string): Row => ({
  collection_id: collectionId,
  edition: 4,
  adopter_id: adopterId,
});

let records: Row[];

beforeAll(async () => {
  await createBase('0087_erased_references', async (client) => {
    await client.query('SET session_replication_role = replica');
    await insert(client, 'collection_edition', {
      collection_id: collectionId,
      edition: 4,
      title: 'The Bell',
      operation_id: randomUUID(),
    });
    await insert(client, 'story', {
      id: erased,
      title: ' ',
      lifecycle: 'active',
      managed_collection_id: randomUUID(),
      current_configuration_revision: 1,
      erased_at: new Date(),
    });
    for (const row of [
      reference(unrecorded, 1),
      reference(unrecorded, 2),
      reference(recorded, 1),
      reference(erased, 1),
    ]) {
      await insert(client, 'story_configuration_reference', row);
    }
    await insert(client, 'collection_adoption', record(recorded));
    return '';
  });
  const target = await clone('adoption_refill');
  await migrate(target, HISTORY);
  records = await withClient(
    target.superUrl,
    async (client) =>
      (
        await client.query<Row>(
          `SELECT collection_id, edition, adopter_id FROM collection_adoption`,
        )
      ).rows,
  );
});

afterAll(teardown);

const recordsOf = (storyId: string) =>
  records.filter((row) => row.adopter_id === storyId);

test('STY-80 a reference that was written without its record is recorded, once', () => {
  assert.deepEqual(recordsOf(unrecorded), [record(unrecorded)]);
});

test('STY-80 a record that is there stays the only one of its reference', () => {
  assert.deepEqual(recordsOf(recorded), [record(recorded)]);
});

test('STY-80 a reference that an erased story still holds is recorded, so that erasing it again gives it back', () => {
  assert.deepEqual(recordsOf(erased), [record(erased)]);
});
