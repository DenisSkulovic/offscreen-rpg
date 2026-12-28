// Upgrades of databases that hold stories: what 0035 and 0036 refuse and what 0037 and 0053 keep. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'vitest';
import type { Client } from 'pg';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createStorytellerServices } from '@offscreen/storyteller';
import { createStoryServices } from '../../src/index.js';

/** A revision's settings columns as they were before 0036. */
const SETTINGS_COLUMNS = 'creative_settings, settings_schema_version';
const SETTINGS_VALUES = `'{"overrides":{}}', 1`;

/** Runs `body` on a database whose history ends at `head`, with a session of the migrator. */
async function onHistory(
  head: string,
  body: (fx: TestDatabase, admin: Client) => Promise<void>,
) {
  const fx = await createTestDatabase({ upTo: head });
  try {
    await body(fx, await fx.openClient('owner'));
  } finally {
    await fx.close();
  }
}

async function seedProfile(fx: TestDatabase) {
  const profile = await createStorytellerServices().creation.create(fx.db, {
    actorId: 'alice',
    requestKey: randomUUID(),
    content: {
      name: 'P',
      description: 'd',
      body: 'b',
      presentation: {},
      skillVersionIds: [],
    },
  });
  assert.ok(profile.status === 'applied' && profile.revisionId);
  return { profileId: profile.profileId, revisionId: profile.revisionId };
}

async function seedStory(
  fx: TestDatabase,
  admin: Client,
  currentRevision: number,
) {
  const collection =
    await createDocumentCollectionServices().collections.createCollection(
      fx.db,
      { userId: 'alice' },
      { operationId: randomUUID(), title: 'Managed' },
    );
  assert.ok(collection.kind === 'created');
  const storyId = randomUUID();
  await admin.query(
    `insert into story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
     values ($1, 'Old', 'active', $2, $3)`,
    [storyId, collection.collectionId, currentRevision],
  );
  return storyId;
}

test('0035 refuses a database that holds an authored passage', async () => {
  await onHistory('0034_retire_prepared_origin', async (fx, admin) => {
    const pin = await seedProfile(fx);
    const storyId = await seedStory(fx, admin, 1);
    await admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction, ${SETTINGS_COLUMNS})
       values ($1, 1, $2, $3, '"Before."', ${SETTINGS_VALUES})`,
      [storyId, pin.profileId, pin.revisionId],
    );
    const textId = randomUUID();
    await admin.query(`insert into text_scope (id) values ($1)`, [storyId]);
    await admin.query(
      `insert into stored_text (id, scope_id, digest, byte_length, encoding, depth, chain_bytes, payload)
       values ($1, $2, $3, 0, 'raw', 0, 0, ''::bytea)`,
      [textId, storyId, 'b'.repeat(64)],
    );
    await admin.query(
      `insert into story_passage (story_id, number, title, text_id, options, provenance, settings, at_hand)
       values ($1, 1, 'Opening', $2, '[]', 'authored', '{}', '[]')`,
      [storyId, textId],
    );
    // The migrator hides the driver message from the operator line and keeps it as the cause.
    await assert.rejects(fx.migrate(), (error: Error) =>
      /stories begun from a retired prepared experience exist.*reset the database/s.test(
        String(error.cause),
      ),
    );
  });
});

test('STY-8 0036 refuses a database that holds any story and keeps its settings', async () => {
  await onHistory('0035_retire_prepared_passages', async (fx, admin) => {
    await seedStory(fx, admin, 1);
    await assert.rejects(fx.migrate(), (error: Error) =>
      /this database holds stories.*clear them or reset the database/s.test(
        String(error.cause),
      ),
    );
    const kept = await admin.query(
      `select 1 from information_schema.columns
       where table_name = 'story_configuration' and column_name = 'creative_settings'`,
    );
    assert.equal(kept.rowCount, 1);
  });
});

test('STY-9 0037 keeps a database with stories, and their configurations have no storyteller prompt', async () => {
  await onHistory('0036_storyteller_is_its_prompt', async (fx, admin) => {
    const pin = await seedProfile(fx);
    const storyId = await seedStory(fx, admin, 1);
    await admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
       values ($1, 1, $2, $3, '"Before."')`,
      [storyId, pin.profileId, pin.revisionId],
    );
    await fx.migrate();
    const kept = await admin.query(
      'select direction, storyteller_prompt from story_configuration',
    );
    assert.deepEqual(kept.rows, [
      { direction: '"Before."', storyteller_prompt: null },
    ]);
  });
});

test('STY-29 STY-52 STY-53 STY-73 0053 drops the words of a recorded start, which keeps its answer', async () => {
  await onHistory('0052_story_list_order_index', async (fx, admin) => {
    const storyId = await seedStory(fx, admin, 1);
    await admin.query(
      `insert into story_member (id, story_id, user_id, can_admin, can_read, can_play)
       values ($1, $2, 'alice', true, true, true)`,
      [randomUUID(), storyId],
    );
    // The record exactly as it was written before: the canonical text and the digest of that text.
    const intent =
      '{"action":"create-story","actor":"alice","input":{"direction":"Begin at dawn.","profile":"default","references":[],"title":"A story"},"v":2}';
    await admin.query(
      `insert into story_receipt (actor_user_id, key, action, intent, digest, story_id, result_configuration_revision)
       values ('alice', 'k', 'create-story', $1, $2, $3, 1)`,
      [intent, createHash('sha256').update(intent).digest('hex'), storyId],
    );

    await fx.migrate();

    const columns = await admin.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_name = 'story_receipt' order by column_name`,
    );
    assert.deepEqual(
      columns.rows.map((row) => row.column_name),
      [
        'action',
        'actor_user_id',
        'created_at',
        'digest',
        'key',
        'result_configuration_revision',
        'story_id',
      ],
    );
    const start = (direction: string) =>
      createStoryServices().creation.create(
        fx.db,
        { userId: 'alice' },
        {
          operationId: 'k',
          title: 'A story',
          profile: 'default',
          direction,
          references: [],
        },
      );
    assert.deepEqual(await start('Begin at dawn.'), {
      kind: 'created',
      storyId,
      configurationRevision: 1,
      replayed: true,
    });
    assert.deepEqual(await start('Begin at dawn!'), {
      kind: 'operation-conflict',
    });
  });
});
