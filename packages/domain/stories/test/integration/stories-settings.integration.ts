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
  type CreationOrigin,
} from '../../src/index.js';
import { intentDigest, requestIntent } from '../../src/stories/identity.js';
import { provision, type StoriesFixture } from '../fixtures/postgres.js';
import { must } from '../fixtures/must.js';
import {
  SETTINGS_COLUMNS,
  SETTINGS_VALUES,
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
const create = (i: unknown, origin?: CreationOrigin) =>
  db.transaction((tx) => createStoryInTransaction(tx, alice, i, origin));
async function made(i: unknown, origin?: CreationOrigin) {
  const r = await create(i, origin);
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
const revisions = async (storyId: string) =>
  (
    await admin.query<Record<string, unknown>>(
      `select revision, template_key, template_version, template_digest,
              prepared_key, prepared_version, prepared_digest
       from story_configuration where story_id = $1 order by revision`,
      [storyId],
    )
  ).rows;

const originPin = { key: 'bell', version: 2, digest: 'b'.repeat(64) };
const template: CreationOrigin = { kind: 'template', pin: originPin };
const bellCeiling = {
  characters: 'broad',
  places: 'compatible-additions',
  groups: 'compatible-additions',
  worldElements: 'compatible-additions',
  history: 'broad',
} as const;
const bell = (locks: string[] = []): CreationOrigin => ({
  kind: 'prepared',
  pin: originPin,
  recommendedProfile: {
    key: 'recommended',
    sourceSequence: 1,
    digest: 'b'.repeat(64),
  },
  inventionCeiling: bellCeiling,
  releaseInvention: bellCeiling,
  releasePreset: 'custom',
  locks,
});
const bellSettings = {
  overrides: {},
  invention: bellCeiling,
  inventionPreset: 'custom' as const,
};

test('provenance: the trio is on revision 1 only and capture keeps reporting it', async () => {
  const pin = await newProfile();
  for (const origin of [template, bell()]) {
    const settings =
      origin.kind === 'prepared' ? bellSettings : creativeSettings;
    const s = await made(input(pin, { creativeSettings: settings }), origin);
    const saved = await saveConfiguration(
      db,
      alice,
      saveInput(
        s.storyId,
        1,
        origin.kind === 'prepared' ? bellSettings : savedSettings,
      ),
    );
    assert.equal(saved.kind, 'saved', JSON.stringify(saved));
    const none = {
      template_key: null,
      template_version: null,
      template_digest: null,
      prepared_key: null,
      prepared_version: null,
      prepared_digest: null,
    };
    assert.deepEqual(await revisions(s.storyId), [
      {
        revision: 1,
        ...none,
        [`${origin.kind}_key`]: originPin.key,
        [`${origin.kind}_version`]: originPin.version,
        [`${origin.kind}_digest`]: originPin.digest,
      },
      { revision: 2, ...none },
    ]);
    const c = await capture(s.storyId);
    assert.equal(c.configurationRevision, 2);
    assert.deepEqual(c.origin, { [origin.kind]: originPin });
    // The ceiling and locks carry forward unchanged.
    assert.deepEqual(
      c.creativeSettings.inventionCeiling,
      origin.kind === 'prepared' ? bellCeiling : everywhere('broad'),
    );
  }
});

test('provenance: named checks refuse partial, double, later-revision and malformed trios', async () => {
  const pin = await newProfile();
  const s = await made(input(pin));
  const hex = 'c'.repeat(64);
  const insert = (revision: number, columns: Record<string, unknown>) => {
    const names = Object.keys(columns);
    return admin.query(
      `insert into story_configuration (story_id, revision, profile_id, profile_revision_id, direction, ${SETTINGS_COLUMNS}, ${names.join(', ')})
       values ($1, ${String(revision)}, $2, $3, '""', ${SETTINGS_VALUES}, ${names.map((_, i) => `$${String(i + 4)}`).join(', ')})`,
      [s.storyId, pin.profileId, pin.revisionId, ...Object.values(columns)],
    );
  };
  const trio = (origin: string, digest = hex) => ({
    [`${origin}_key`]: 'bell',
    [`${origin}_version`]: 1,
    [`${origin}_digest`]: digest,
  });
  // Revision 1 exists already, so free it for the rows that must reach the revision-1 checks.
  await admin.query(
    'delete from story_configuration where story_id = $1 and revision = 1',
    [s.storyId],
  );
  const refused = async (
    revision: number,
    columns: Record<string, unknown>,
    constraint: string,
  ) =>
    assert.rejects(
      insert(revision, columns),
      (e: { code?: string; constraint?: string }) =>
        e.code === '23514' && e.constraint === constraint,
      constraint,
    );
  await refused(
    1,
    { template_key: 'bell' },
    'story_configuration_template_trio_check',
  );
  await refused(
    1,
    { prepared_version: 1, prepared_digest: hex },
    'story_configuration_prepared_trio_check',
  );
  await refused(
    1,
    { ...trio('template'), ...trio('prepared') },
    'story_configuration_one_origin_check',
  );
  await refused(
    2,
    trio('template'),
    'story_configuration_origin_revision_check',
  );
  await refused(
    1,
    trio('template', 'G'.repeat(64)),
    'story_configuration_template_digest_check',
  );
  await insert(1, trio('prepared'));
});

test('settings: refusals write nothing; the Bell ceiling and a lock bind', async () => {
  const pin = await newProfile();
  const before = await counts();
  assert.deepEqual(
    await create(input(pin, { creativeSettings: savedSettings })),
    { kind: 'invalid-settings', issues: [{ code: 'ceiling-required' }] },
  );
  const above = await create(
    input(pin, {
      creativeSettings: {
        ...bellSettings,
        invention: { ...bellCeiling, places: 'broad' },
      },
    }),
    bell(),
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

  const s = await made(
    input(pin, { creativeSettings: bellSettings }),
    bell(['invention.places']),
  );
  const mid = await counts();
  const changed = await saveConfiguration(
    db,
    alice,
    saveInput(s.storyId, 1, {
      ...bellSettings,
      invention: { ...bellCeiling, places: 'reference-only' },
    }),
  );
  assert.deepEqual(changed, {
    kind: 'invalid-settings',
    issues: [{ code: 'locked-value', domain: 'places' }],
  });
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
  assert.deepEqual((await capture(s.storyId)).creativeSettings.locks, [
    'invention.places',
  ]);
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
  const prepared = await made(
    input(pin, { creativeSettings: bellSettings }),
    bell(),
  );
  for (const [storyId, valid] of [
    [custom.storyId, narrow],
    [prepared.storyId, bellSettings],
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

test('replay identity: origin and settings are part of the create intent', async () => {
  const pin = await newProfile();
  const i = input(pin);
  const [a, b] = await Promise.all([create(i, template), create(i, template)]);
  assert.ok(a.kind === 'created' && b.kind === 'created');
  assert.equal(a.storyId, b.storyId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
  const before = await counts();
  for (const [other, origin] of [
    [i, undefined],
    [i, { kind: 'template', pin: { ...originPin, version: 3 } }],
    [
      {
        ...i,
        creativeSettings: {
          ...creativeSettings,
          overrides: { surpriseCharacter: { guidance: 'gentle' } },
        },
      },
      template,
    ],
  ] as const) {
    assert.deepEqual(
      await create(other, origin as CreationOrigin | undefined),
      {
        kind: 'operation-conflict',
      },
    );
  }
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
    asV1(requestIntent('create-story', alice, { ...rest, origin: null })),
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
  const s = await made(
    input(pin, { creativeSettings: bellSettings }),
    bell(['invention.places']),
  );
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
  // Even a value the current locks would refuse is a conflict, not a settings refusal.
  assert.deepEqual(
    await saveConfiguration(db, alice, {
      ...first,
      creativeSettings: {
        ...bellSettings,
        invention: { ...bellCeiling, places: 'reference-only' },
      },
    }),
    { kind: 'operation-conflict' },
  );
  // Authority precedes settings validation: a non-member learns nothing about the locks.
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
    locks: [],
  });
  assert.deepEqual(c.origin, {});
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

test('STY-4 an identical prepared start replays after the profile it resolved to changed, and a different customization conflicts', async () => {
  const first = await newProfile();
  const republished = await newProfile();
  const request = input(first, { creativeSettings: bellSettings });
  const created = await made(request, bell());
  const again = await create({ ...request, profile: republished }, bell());
  assert.deepEqual(again, { ...created, replayed: true });
  const different = await create(
    {
      ...request,
      creativeSettings: { ...bellSettings, inventionPreset: 'open-world' },
    },
    bell(),
  );
  assert.deepEqual(different, { kind: 'operation-conflict' });
});
