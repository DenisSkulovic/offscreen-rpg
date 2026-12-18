// W6-01 native proof of the creative-settings migration backfill: rows written on the previous
// head survive migration 0010. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { z } from 'zod';
import { createCollection } from '@offscreen/document-collections';
import { applyMigrations } from '@offscreen/db/migrate';
import { createProfile } from '@offscreen/storyteller';
import { storedCreativeSettingsSchema } from '../../src/configuration/creative-settings.js';
import {
  MIGRATOR,
  REAL_HISTORY,
  provision,
  type StoriesFixture,
} from '../fixtures/postgres.js';
import { must } from '../fixtures/must.js';
import { everywhere } from '../fixtures/settings.js';

interface ConfigurationRow extends Record<string, unknown> {
  creative_settings: unknown;
  settings_schema_version: number;
  template_key: string | null;
  prepared_key: string | null;
}

const PREVIOUS_HEAD = 9;
let fx: StoriesFixture;
let admin: Client;
let history: string;

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number() })),
});

before(async () => {
  history = mkdtempSync(join(tmpdir(), 'sty-history-'));
  cpSync(REAL_HISTORY, history, { recursive: true });
  const file = join(history, 'meta/_journal.json');
  const journal = journalSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  journal.entries = journal.entries.filter((e) => e.idx <= PREVIOUS_HEAD);
  writeFileSync(file, JSON.stringify(journal));
  fx = await provision(history);
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  // `before` may have failed part-way: whatever it did not assign is not there to close.
  const made: { admin?: Client; fx?: StoriesFixture } = { admin, fx };
  await made.admin?.end().catch(() => undefined);
  await made.fx?.cleanup();
  if (history) {
    rmSync(history, { recursive: true, force: true });
  }
});

test('0010 backfills existing revisions with the custom-world default and keeps no default', async () => {
  const profile = await createProfile(fx.runtime, {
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
  const insertRevision = (storyId: string, revision: number) =>
    admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
       values ($1, $2, $3, $4, '"Before."')`,
      [storyId, revision, profile.profileId, profile.revisionId],
    );
  const stories: string[] = [];
  for (let k = 0; k < 2; k++) {
    const collection = await createCollection(
      fx.runtime,
      { userId: 'alice' },
      { operationId: randomUUID(), title: 'Managed' },
    );
    assert.ok(collection.kind === 'created');
    const storyId = randomUUID();
    stories.push(storyId);
    await admin.query(
      `insert into story (id, title, lifecycle, managed_collection_id, current_configuration_revision)
       values ($1, 'Old', 'active', $2, 2)`,
      [storyId, collection.collectionId],
    );
    await insertRevision(storyId, 1);
    await insertRevision(storyId, 2);
  }

  const database = new URL(fx.migratorUrl).pathname.slice(1);
  await applyMigrations(
    {
      connectionString: fx.migratorUrl,
      expectedDatabase: database,
      expectedRole: MIGRATOR,
    },
    REAL_HISTORY,
  );

  const rows = (
    await admin.query<ConfigurationRow>(
      `select creative_settings, settings_schema_version, template_key, prepared_key
       from story_configuration where story_id = any($1)`,
      [stories],
    )
  ).rows;
  assert.equal(rows.length, 4);
  for (const row of rows) {
    assert.deepEqual(
      storedCreativeSettingsSchema.parse(row.creative_settings),
      {
        overrides: {},
        invention: everywhere('broad'),
        inventionPreset: 'open-world',
        inventionCeiling: everywhere('broad'),
        locks: [],
      },
    );
    assert.equal(row.settings_schema_version, 1);
    assert.equal(row.template_key, null);
    assert.equal(row.prepared_key, null);
  }
  const defaults = await admin.query(
    `select column_name, column_default, is_nullable from information_schema.columns
     where table_name = 'story_configuration'
       and column_name in ('creative_settings', 'settings_schema_version')
     order by column_name`,
  );
  assert.deepEqual(defaults.rows, [
    {
      column_name: 'creative_settings',
      column_default: null,
      is_nullable: 'NO',
    },
    {
      column_name: 'settings_schema_version',
      column_default: null,
      is_nullable: 'NO',
    },
  ]);
  await assert.rejects(
    insertRevision(must(stories[0]), 3),
    (e: { code?: string; column?: string }) =>
      e.code === '23502' && e.column === 'creative_settings',
  );
});
