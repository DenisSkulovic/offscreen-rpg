// W6-01 G02 native cases: creative settings, provenance, replay identity and capture.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import {
  createProfile,
  saveProfile,
  type ProfileContent,
} from '@offscreen/storyteller';
import type { Db } from '@offscreen/db';
import {
  createStory,
  createStoryInTransaction,
  readCaptureForAdmission,
  saveConfiguration,
} from '../../src/index.js';
import { intentDigest, requestIntent } from '../../src/stories/identity.js';
import { provision, type StoriesFixture } from '../fixtures/postgres.js';
import { must } from '../fixtures/must.js';
import {
  creativeSettings,
  everywhere,
  savedSettings,
} from '../fixtures/settings.js';

let fx: StoriesFixture;
let db: Db;
let admin: Client;
const alice = { userId: 'alice' };

before(async () => {
  fx = await provision();
  db = fx.runtime;
  admin = new Client({ connectionString: fx.migratorUrl });
  await admin.connect();
});
after(async () => {
  // `before` may have failed part-way: whatever it did not assign is not there to close.
  const made: { admin?: Client; fx?: StoriesFixture } = { admin, fx };
  await made.admin?.end().catch(() => undefined);
  await made.fx?.cleanup();
});

async function newProfile(
  creativeDefaults?: ProfileContent['creativeDefaults'],
) {
  const r = await createProfile(db, {
    actorId: 'alice',
    requestKey: randomUUID(),
    content: {
      name: 'P',
      description: 'd',
      body: 'b',
      presentation: {},
      skillVersionIds: [],
      ...(creativeDefaults !== undefined && { creativeDefaults }),
    },
  });
  assert.ok(r.status === 'applied' && r.revisionId, JSON.stringify(r));
  return { profileId: r.profileId, revisionId: r.revisionId };
}
type Pin = Awaited<ReturnType<typeof newProfile>>;
const input = (pin: Pin, extra: Record<string, unknown> = {}) => ({
  operationId: randomUUID() as string,
  title: 'A story',
  profile: pin,
  direction: 'Begin.',
  references: [],
  creativeSettings,
  ...extra,
});
const create = (i: unknown) =>
  db.transaction((tx) => createStoryInTransaction(tx, alice, i));
async function made(i: unknown) {
  const r = await create(i);
  assert.ok(r.kind === 'created', JSON.stringify(r));
  return r;
}
const saveInput = (
  storyId: string,
  expectedRevision: number,
  settings: unknown = savedSettings,
) => ({
  storyId,
  expectedRevision,
  key: randomUUID() as string,
  direction: 'Begin.',
  references: [],
  creativeSettings: settings,
});
const capture = (storyId: string) =>
  db.transaction((tx) => readCaptureForAdmission(tx, storyId));
async function counts() {
  const r = await admin.query<Record<string, number>>(
    `select (select count(*)::int from story) as stories,
            (select count(*)::int from story_configuration) as configurations,
            (select count(*)::int from story_receipt) as receipts,
            (select count(*)::int from document_collection) as collections`,
  );
  return must(r.rows[0]);
}
const bellCeiling = {
  characters: 'broad',
  places: 'compatible-additions',
  groups: 'compatible-additions',
  worldElements: 'compatible-additions',
  history: 'broad',
} as const;
const bellSettings = {
  overrides: {},
  invention: bellCeiling,
  inventionPreset: 'custom' as const,
};
const bellStated = { ...bellSettings, inventionCeiling: bellCeiling };

test('a story keeps no origin: the table has no template columns and capture reports none', async () => {
  const pin = await newProfile();
  const s = await made(input(pin));
  const saved = await saveConfiguration(db, alice, saveInput(s.storyId, 1));
  assert.equal(saved.kind, 'saved', JSON.stringify(saved));
  const stored = await admin.query(
    `select column_name from information_schema.columns
     where table_name = 'story_configuration' and column_name ~ '^(template|prepared)_'`,
  );
  assert.deepEqual(stored.rows, []);
  const c = await capture(s.storyId);
  assert.equal(c.configurationRevision, 2);
  assert.equal('origin' in c, false);
  // The ceiling carries forward unchanged.
  assert.deepEqual(c.creativeSettings.inventionCeiling, everywhere('broad'));
});

test('settings: refusals write nothing; the stated ceiling binds', async () => {
  const pin = await newProfile();
  const before = await counts();
  assert.deepEqual(
    await create(input(pin, { creativeSettings: savedSettings })),
    { kind: 'invalid-settings', issues: [{ code: 'ceiling-required' }] },
  );
  const above = await create(
    input(pin, {
      creativeSettings: {
        ...bellStated,
        invention: { ...bellCeiling, places: 'broad' },
      },
    }),
  );
  assert.deepEqual(above, {
    kind: 'invalid-settings',
    issues: [{ code: 'above-ceiling', domain: 'places' }],
  });
  const nul = await create(
    input(pin, {
      creativeSettings: {
        ...creativeSettings,
        overrides: { tone: { tags: [], guidance: 'a\0b' } },
      },
    }),
  );
  assert.equal(nul.kind, 'invalid-input');
  assert.deepEqual(await counts(), before);

  const s = await made(input(pin, { creativeSettings: bellStated }));
  const mid = await counts();
  const ceiling = await saveConfiguration(
    db,
    alice,
    saveInput(s.storyId, 1, creativeSettings),
  );
  assert.equal(ceiling.kind, 'invalid-input');
  assert.deepEqual(await counts(), mid);
  const kept = await saveConfiguration(
    db,
    alice,
    saveInput(s.storyId, 1, {
      ...bellSettings,
      invention: { ...bellCeiling, history: 'reference-only' },
    }),
  );
  assert.equal(kept.kind, 'saved', JSON.stringify(kept));
});

test('settings: every save is held to the stored ceiling, also after narrowing', async () => {
  const pin = await newProfile();
  const narrow = {
    overrides: {},
    invention: everywhere('compatible-additions'),
    inventionPreset: 'custom' as const,
  };
  const custom = await made(
    input(pin, {
      creativeSettings: {
        ...narrow,
        inventionCeiling: everywhere('compatible-additions'),
      },
    }),
  );
  const stated = await made(input(pin, { creativeSettings: bellStated }));
  for (const [storyId, valid] of [
    [custom.storyId, narrow],
    [stated.storyId, bellSettings],
  ] as const) {
    const wider = {
      ...valid,
      invention: { ...valid.invention, places: 'broad' },
    };
    const refusal = {
      kind: 'invalid-settings',
      issues: [{ code: 'above-ceiling', domain: 'places' }],
    };
    const before = await counts();
    assert.deepEqual(
      await saveConfiguration(db, alice, saveInput(storyId, 1, wider)),
      refusal,
    );
    assert.deepEqual(await counts(), before);
    const narrowed = await saveConfiguration(
      db,
      alice,
      saveInput(storyId, 1, {
        ...valid,
        invention: everywhere('reference-only'),
      }),
    );
    assert.equal(narrowed.kind, 'saved', JSON.stringify(narrowed));
    assert.deepEqual(
      await saveConfiguration(db, alice, saveInput(storyId, 2, wider)),
      refusal,
    );
  }
});

test('replay identity: settings are part of the create intent and no origin is stored in it', async () => {
  const pin = await newProfile();
  const i = input(pin);
  const [a, b] = await Promise.all([create(i), create(i)]);
  assert.ok(a.kind === 'created' && b.kind === 'created');
  assert.equal(a.storyId, b.storyId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  const before = await counts();
  const receipt = await admin.query<{ intent: string }>(
    `select intent from story_receipt where actor_user_id = 'alice' and key = $1`,
    [i.operationId],
  );
  assert.doesNotMatch(receipt.rows[0]?.intent ?? '', /origin/);
  assert.deepEqual(
    await create({
      ...i,
      creativeSettings: {
        ...creativeSettings,
        overrides: { surpriseCharacter: { guidance: 'gentle' } },
      },
    }),
    { kind: 'operation-conflict' },
  );
  assert.deepEqual(await counts(), before);
});

test('replay identity: a version 1 receipt never replays', async () => {
  const pin = await newProfile();
  const s = await made(input(pin));
  const i = input(pin);
  const asV1 = (intent: string) => intent.replace(/"v":2}$/, '"v":1}');
  const record = async (action: string, key: string, intent: string) =>
    admin.query(
      `insert into story_receipt (actor_user_id, key, action, intent, digest, story_id, result_configuration_revision)
       values ('alice', $1, $2, $3, $4, $5, 1)`,
      [key, action, intent, intentDigest(intent), s.storyId],
    );
  const { operationId, ...rest } = i;
  await record(
    'create-story',
    operationId,
    asV1(requestIntent('create-story', alice, rest)),
  );
  assert.deepEqual(await createStory(db, alice, i), {
    kind: 'operation-conflict',
  });
  const save = saveInput(s.storyId, 1);
  const { key, ...saved } = save;
  await record(
    'save-configuration',
    key,
    asV1(
      requestIntent('save-configuration', alice, {
        ...saved,
        profilePin: null,
      }),
    ),
  );
  assert.deepEqual(await saveConfiguration(db, alice, save), {
    kind: 'operation-conflict',
  });
});

test('replay identity: a save replays its first result after later revisions; changed settings conflict', async () => {
  const pin = await newProfile();
  const s = await made(input(pin, { creativeSettings: bellStated }));
  const first = saveInput(s.storyId, 1, bellSettings);
  const one = await saveConfiguration(db, alice, first);
  assert.deepEqual(one, {
    kind: 'saved',
    storyId: s.storyId,
    configurationRevision: 2,
    replayed: false,
  });
  const two = await saveConfiguration(
    db,
    alice,
    saveInput(s.storyId, 2, {
      ...bellSettings,
      invention: { ...bellCeiling, history: 'reference-only' },
    }),
  );
  assert.equal(two.kind, 'saved');
  assert.deepEqual(await saveConfiguration(db, alice, first), {
    ...one,
    replayed: true,
  });
  const before = await counts();
  assert.deepEqual(
    await saveConfiguration(db, alice, {
      ...first,
      creativeSettings: {
        ...bellSettings,
        invention: { ...bellCeiling, groups: 'reference-only' },
      },
    }),
    { kind: 'operation-conflict' },
  );
  // Authority precedes settings validation: a non-member learns nothing about the ceiling.
  assert.deepEqual(
    await saveConfiguration(
      db,
      { userId: 'mallory' },
      saveInput(s.storyId, 3, {
        ...bellSettings,
        invention: everywhere('broad'),
      }),
    ),
    { kind: 'not-available' },
  );
  assert.deepEqual(await counts(), before);
});

test('capture: the pinned profile revision supplies defaults and an override replaces its field', async () => {
  const defaults = {
    tone: { tags: ['grim'], guidance: 'cold' },
    dramaticRhythm: { policy: 'quiet' as const },
  };
  const overrides = { tone: { tags: ['wry'] } };
  const withDefaults = await newProfile(defaults);
  const s = await made(
    input(withDefaults, {
      creativeSettings: { ...creativeSettings, overrides },
    }),
  );
  const c = await capture(s.storyId);
  assert.deepEqual(c.profile.creativeDefaults, defaults);
  assert.deepEqual(c.effectiveSettings.writerFacing, {
    tone: { tags: ['wry'] },
    dramaticRhythm: { policy: 'quiet' },
  });
  assert.deepEqual(c.effectiveSettings.permissions, {
    invention: everywhere('broad'),
    inventionCeiling: everywhere('broad'),
    inventionPreset: 'open-world',
  });
  assert.equal('origin' in c, false);
  // A newer profile revision with other defaults does not reach the pinned configuration.
  const later = await saveProfile(db, {
    actorId: 'alice',
    profileId: withDefaults.profileId,
    requestKey: randomUUID(),
    expectedRevisionId: withDefaults.revisionId,
    content: {
      name: 'P',
      description: 'd',
      body: 'b',
      presentation: {},
      skillVersionIds: [],
      creativeDefaults: { dramaticRhythm: { policy: 'eventful' } },
    },
  });
  assert.ok(
    later.status === 'applied' && later.revisionId !== withDefaults.revisionId,
    JSON.stringify(later),
  );
  assert.deepEqual(
    (await capture(s.storyId)).profile.creativeDefaults,
    defaults,
  );

  const plain = await made(
    input(await newProfile(), {
      creativeSettings: { ...creativeSettings, overrides },
    }),
  );
  const p = await capture(plain.storyId);
  assert.equal(p.profile.creativeDefaults, null);
  assert.deepEqual(p.effectiveSettings.writerFacing, overrides);
});
