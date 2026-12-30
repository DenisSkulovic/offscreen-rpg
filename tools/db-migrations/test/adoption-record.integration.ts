// Specification test of the record of adopters (migration 0070) on a real PostgreSQL. The database
// before it is the history through 0069, with references written as a superuser with triggers and
// foreign keys off.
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

const reference = (storyId: string, revision: number): Row => ({
  story_id: storyId,
  configuration_revision: revision,
  collection_id: collectionId,
  edition: 4,
  alias: 'the-bell',
});

/** One story holds the edition in two revisions, another in one. */
const stories = [randomUUID(), randomUUID()].toSorted();

let records: Row[];

beforeAll(async () => {
  await createBase('0069_collection_erasure', async (client) => {
    await client.query('SET session_replication_role = replica');
    const [first = '', second = ''] = stories;
    // The one row that the new record refers to has to be there.
    await insert(client, 'collection_edition', {
      collection_id: collectionId,
      edition: 4,
      title: 'The Bell',
      operation_id: randomUUID(),
    });
    for (const row of [
      reference(first, 1),
      reference(first, 2),
      reference(second, 1),
    ]) {
      await insert(client, 'story_configuration_reference', row);
    }
    return '';
  });
  const target = await clone('adoption_record');
  await migrate(target, HISTORY);
  records = await withClient(
    target.superUrl,
    async (client) =>
      (
        await client.query<Row>(
          `SELECT collection_id, edition, adopter_id FROM collection_adoption ORDER BY adopter_id`,
        )
      ).rows,
  );
});

afterAll(teardown);

test('STY-80 each story that held a reference before the record is an adopter of its edition, once', () => {
  assert.deepEqual(
    records,
    stories.map((storyId) => ({
      collection_id: collectionId,
      edition: 4,
      adopter_id: storyId,
    })),
  );
});
