// Native proof of the pre-release cutover migrations: what 0035 and 0036 refuse and remove and what 0037 adds. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Client } from 'pg';
import { z } from 'zod';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createMigrationService } from '@offscreen/db/migrate';
import { createStorytellerServices } from '@offscreen/storyteller';
import {
  MIGRATOR,
  REAL_HISTORY,
  provision,
  type StoriesFixture,
} from '../fixtures/postgres.js';

/** A revision's settings columns as they were before 0036. */
const SETTINGS_COLUMNS = 'creative_settings, settings_schema_version';
const SETTINGS_VALUES = `'{"overrides":{}}', 1`;

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number() })),
});

/** Provisions a database whose migration history stops at `head`, runs `body`, and removes it. */
async function onHistory(
  head: number,
  body: (fx: StoriesFixture, admin: Client) => Promise<void>,
) {
  const history = mkdtempSync(join(tmpdir(), 'sty-history-'));
  let fx: StoriesFixture | undefined;
  let admin: Client | undefined;
  try {
    cpSync(REAL_HISTORY, history, { recursive: true });
    const file = join(history, 'meta/_journal.json');
    const journal = journalSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    journal.entries = journal.entries.filter((e) => e.idx <= head);
    writeFileSync(file, JSON.stringify(journal));
    fx = await provision(history);
    admin = new Client({ connectionString: fx.migratorUrl });
    await admin.connect();
    await body(fx, admin);
  } finally {
    await admin?.end().catch(() => undefined);
    await fx?.cleanup();
    rmSync(history, { recursive: true, force: true });
  }
}

const migrateToHead = (fx: StoriesFixture) =>
  createMigrationService().applyMigrations(
    {
      connectionString: fx.migratorUrl,
      expectedDatabase: new URL(fx.migratorUrl).pathname.slice(1),
      expectedRole: MIGRATOR,
    },
    REAL_HISTORY,
  );

async function seedProfile(fx: StoriesFixture) {
  const profile = await createStorytellerServices().creation.create(
    fx.runtime,
    {
      actorId: 'alice',
      requestKey: randomUUID(),
      content: {
        name: 'P',
        description: 'd',
        body: 'b',
        presentation: {},
        skillVersionIds: [],
      },
    },
  );
  assert.ok(profile.status === 'applied' && profile.revisionId);
  return { profileId: profile.profileId, revisionId: profile.revisionId };
}

async function seedStory(
  fx: StoriesFixture,
  admin: Client,
  currentRevision: number,
) {
  const collection =
    await createDocumentCollectionServices().collections.create(
      fx.runtime,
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
  await onHistory(34, async (fx, admin) => {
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
    await assert.rejects(migrateToHead(fx), (error: Error) =>
      /stories begun from a retired prepared experience exist.*reset the database/s.test(
        String(error.cause),
      ),
    );
  });
});

test('STY-8 without stories, 0035 makes the passage profile revision and step required and 0036 drops the settings columns', async () => {
  await onHistory(34, async (fx, admin) => {
    await migrateToHead(fx);
    const columns = await admin.query(
      `select column_name, is_nullable from information_schema.columns
       where table_name = 'story_passage'
         and column_name in ('profile_revision', 'step_id', 'provenance')
       order by column_name`,
    );
    assert.deepEqual(columns.rows, [
      { column_name: 'profile_revision', is_nullable: 'NO' },
      { column_name: 'step_id', is_nullable: 'NO' },
    ]);
    const left = await admin.query(
      `select table_name, column_name from information_schema.columns
       where (table_name, column_name) in (
         ('story_configuration', 'creative_settings'),
         ('story_configuration', 'settings_schema_version'),
         ('story_passage', 'settings'),
         ('storyteller_profile_revision', 'creative_defaults'))`,
    );
    assert.deepEqual(left.rows, []);
  });
});

test('STY-8 0036 refuses a database that holds any story and keeps its settings', async () => {
  await onHistory(35, async (fx, admin) => {
    await seedStory(fx, admin, 1);
    await assert.rejects(migrateToHead(fx), (error: Error) =>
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

const sha256 = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

/** A skill version of these files, stored as the Storyteller stores one. */
async function seedSkill(
  admin: Client,
  name: string,
  files: readonly string[],
) {
  const id = randomUUID();
  const entries: Record<string, { blobHash: string }> = {};
  for (const [index, content] of files.entries()) {
    const hash = sha256(content);
    await admin.query(
      `insert into skill_blob (hash, content, size) values ($1, $2, $3) on conflict do nothing`,
      [hash, content, Buffer.byteLength(content)],
    );
    entries[`file-${String(index)}.md`] = { blobHash: hash };
  }
  await admin.query(
    `insert into skill_version (id, name, version, digest, tree) values ($1, $2, 1, $3, $4)`,
    [id, name, sha256(name), JSON.stringify({ entries })],
  );
  return id;
}

/** A profile with one revision that selects these skill versions. */
async function seedRevision(
  admin: Client,
  builtinKey: string | null,
  skillVersionIds: readonly string[],
) {
  const profileId = randomUUID();
  const revisionId = randomUUID();
  await admin.query(
    `insert into storyteller_profile (id, kind, builtin_key) values ($1, $2, $3)`,
    [profileId, builtinKey === null ? 'custom' : 'builtin', builtinKey],
  );
  await admin.query(
    `insert into storyteller_profile_revision
       (id, profile_id, revision, name, description, body, body_sha256, presentation, created_by)
     values ($1, $2, 1, 'P', 'd', 'b', $3, '{}', 'seed')`,
    [revisionId, profileId, sha256('b')],
  );
  for (const skillVersionId of skillVersionIds) {
    await admin.query(
      `insert into storyteller_profile_revision_skill (profile_revision_id, skill_version_id) values ($1, $2)`,
      [revisionId, skillVersionId],
    );
  }
  return revisionId;
}

test('STL-8 0036 removes the built-in skill links with the skills and bytes only they used', async () => {
  await onHistory(35, async (fx, admin) => {
    const guide = await seedSkill(admin, 'guide', ['guide only', 'shared']);
    const copied = await seedSkill(admin, 'copied', ['copied']);
    const own = await seedSkill(admin, 'own', ['shared', 'own only']);
    await seedRevision(admin, 'novelist', [guide, copied]);
    const custom = await seedRevision(admin, null, [copied, own]);
    await migrateToHead(fx);

    const links = await admin.query<{ revision: string; skill: string }>(
      `select profile_revision_id as revision, skill_version_id as skill
       from storyteller_profile_revision_skill order by 2`,
    );
    assert.deepEqual(
      links.rows,
      [copied, own].sort().map((skill) => ({ revision: custom, skill })),
    );
    const versions = await admin.query<{ name: string }>(
      'select name from skill_version order by name',
    );
    assert.deepEqual(versions.rows, [{ name: 'copied' }, { name: 'own' }]);
    const blobs = await admin.query<{ content: string }>(
      'select content from skill_blob order by content',
    );
    assert.deepEqual(blobs.rows, [
      { content: 'copied' },
      { content: 'own only' },
      { content: 'shared' },
    ]);
  });
});

test('STY-9 0037 keeps a database with stories, and their configurations have no storyteller prompt', async () => {
  await onHistory(36, async (fx, admin) => {
    const pin = await seedProfile(fx);
    const storyId = await seedStory(fx, admin, 1);
    await admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
       values ($1, 1, $2, $3, '"Before."')`,
      [storyId, pin.profileId, pin.revisionId],
    );
    await migrateToHead(fx);
    const kept = await admin.query(
      'select direction, storyteller_prompt from story_configuration',
    );
    assert.deepEqual(kept.rows, [
      { direction: '"Before."', storyteller_prompt: null },
    ]);
    for (const refused of ['', '   ', 'x'.repeat(8193)]) {
      await assert.rejects(
        admin.query('update story_configuration set storyteller_prompt = $1', [
          refused,
        ]),
        /story_configuration_storyteller_prompt_check/,
      );
    }
  });
});
