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
import { test } from 'node:test';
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
import {
  SETTINGS_COLUMNS,
  SETTINGS_VALUES,
  creativeSettings,
  everywhere,
} from '../fixtures/settings.js';

interface ConfigurationRow extends Record<string, unknown> {
  creative_settings: unknown;
  settings_schema_version: number;
}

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
  applyMigrations(
    {
      connectionString: fx.migratorUrl,
      expectedDatabase: new URL(fx.migratorUrl).pathname.slice(1),
      expectedRole: MIGRATOR,
    },
    REAL_HISTORY,
  );

async function seedProfile(fx: StoriesFixture) {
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
  return { profileId: profile.profileId, revisionId: profile.revisionId };
}

async function seedStory(
  fx: StoriesFixture,
  admin: Client,
  currentRevision: number,
) {
  const collection = await createCollection(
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

test('0010 backfills existing revisions with the custom-world default and keeps no default', async () => {
  await onHistory(9, async (fx, admin) => {
    const profile = await seedProfile(fx);
    const insertRevision = (storyId: string, revision: number) =>
      admin.query(
        `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction)
         values ($1, $2, $3, $4, '"Before."')`,
        [storyId, revision, profile.profileId, profile.revisionId],
      );
    const stories: string[] = [];
    for (let k = 0; k < 2; k++) {
      const storyId = await seedStory(fx, admin, 2);
      stories.push(storyId);
      await insertRevision(storyId, 1);
      await insertRevision(storyId, 2);
    }
    await migrateToHead(fx);

    const rows = (
      await admin.query<ConfigurationRow>(
        `select creative_settings, settings_schema_version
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
        },
      );
      assert.equal(row.settings_schema_version, 1);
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
});

test('0034 strips the stored locks and drops the template origin columns and checks', async () => {
  await onHistory(33, async (fx, admin) => {
    const pin = await seedProfile(fx);
    const storyId = await seedStory(fx, admin, 1);
    const stored = { ...creativeSettings, locks: [{ field: 'tone' }] };
    await admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction, ${SETTINGS_COLUMNS}, template_key, template_version, template_digest)
       values ($1, 1, $2, $3, '"Before."', $4, 1, 'bell', 1, $5)`,
      [storyId, pin.profileId, pin.revisionId, stored, 'a'.repeat(64)],
    );
    await migrateToHead(fx);
    const rows = (
      await admin.query<ConfigurationRow>(
        `select creative_settings, settings_schema_version
         from story_configuration where story_id = $1`,
        [storyId],
      )
    ).rows;
    assert.equal(rows.length, 1);
    const settings = z.looseObject({}).parse(rows[0]?.creative_settings);
    assert.equal('locks' in settings, false);
    assert.equal(settings.inventionPreset, 'open-world');
    const left = await admin.query(
      `select column_name from information_schema.columns
       where table_name = 'story_configuration' and column_name ~ '^(template|prepared)_'`,
    );
    assert.deepEqual(left.rows, []);
    const checks = await admin.query(
      `select conname from pg_constraint
       where conrelid = 'story_configuration'::regclass
         and conname ~ 'template|prepared|origin'`,
    );
    assert.deepEqual(checks.rows, []);
  });
});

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

test('0035 makes the passage profile revision and step required on a database without authored passages', async () => {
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
  });
});
