import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import {
  AuthorityDenied,
  createStoryServices,
  createStoryTransactionServices,
} from '../../src/index.js';

const storyServices = createStoryTransactionServices();
import { deriveAlias, slugify } from '../../src/configuration/alias.rules.js';
import {
  MANAGED_COLLECTION_OPERATION_LABEL,
  STORY_ID_LABEL,
  deriveId,
  deriveManagedCollectionOperationId,
  deriveStoryId,
  intentDigest,
  requestIntent,
} from '../../src/receipts/identity.rules.js';
import {
  decodeDirection,
  encodeDirection,
} from '../../src/configuration/direction.mapper.js';
import { ConfigurationRepository } from '../../src/configuration/configuration.repository.js';
import {
  createStorySchema,
  saveConfigurationSchema,
} from '../../src/story/operation.schema.js';

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pin = { profileId: uuid(1), revisionId: uuid(2) };
const ref = (n: number) => ({ collectionId: uuid(10 + n), edition: 0 });
const refId = (n: number) => uuid(10 + n);
const base = {
  operationId: 'key-1',
  title: 'A story',
  profile: pin,
  direction: 'go',
  references: [] as unknown[],
};

test('STY-11 create input: at most four references', () => {
  const four = { ...base, references: [1, 2, 3, 4].map(refId) };
  assert.equal(createStorySchema.safeParse(four).success, true);
  const five = { ...base, references: [1, 2, 3, 4, 5].map(refId) };
  assert.equal(createStorySchema.safeParse(five).success, false);
});

test('duplicate collection in references is rejected', () => {
  assert.equal(
    createStorySchema.safeParse({ ...base, references: [refId(1), refId(1)] })
      .success,
    false,
  );
});

test('direction bound is exactly 24000 UTF-16 units', () => {
  const ok = (direction: string) =>
    createStorySchema.safeParse({ ...base, direction }).success;
  assert.equal(ok('a'.repeat(24000)), true);
  assert.equal(ok('a'.repeat(24001)), false);
  // 12000 astral code points are 24000 units; 12001 are 24002.
  assert.equal(ok('\u{1F600}'.repeat(12000)), true);
  assert.equal(ok('\u{1F600}'.repeat(12001)), false);
  assert.equal(ok('\ud800'), false, 'lone surrogate');
  assert.equal(ok('a\0b'), true, 'NUL is valid scalar text');
});

test('STY-9 a storyteller prompt outside the bound of a profile body is invalid input', () => {
  const ok = (storytellerPrompt: string) =>
    createStorySchema.safeParse({ ...base, storytellerPrompt }).success;
  assert.equal(ok('\u00e9'.repeat(4096)), true);
  for (const refused of [
    '',
    ' \n\t ',
    'x'.repeat(8193),
    '\u{1F600}'.repeat(2049),
    'a\0b',
    'a\ud800b',
  ]) {
    assert.equal(ok(refused), false, refused.slice(0, 8));
  }
});

test('strict schemas reject client alias and alreadyAdopted', () => {
  assert.equal(
    createStorySchema.safeParse({
      ...base,
      references: [{ ...ref(1), alias: 'mine' }],
    }).success,
    false,
  );
  assert.equal(
    createStorySchema.safeParse({
      ...base,
      references: [{ ...ref(1), alreadyAdopted: true }],
    }).success,
    false,
  );
  assert.equal(
    saveConfigurationSchema.safeParse({
      storyId: uuid(3),
      expectedRevision: 1,
      key: 'k',
      direction: '',
      references: [{ ...ref(1), alreadyAdopted: true }],
    }).success,
    false,
  );
  assert.equal(
    saveConfigurationSchema.safeParse({
      storyId: uuid(3),
      expectedRevision: 1,
      key: 'k',
      direction: '',
      references: [],
      extra: 1,
    }).success,
    false,
  );
});

test('save input: pin is optional, revision is a positive integer', () => {
  const save = {
    storyId: uuid(3),
    expectedRevision: 1,
    key: 'k',
    direction: '',
    references: [],
  };
  assert.equal(saveConfigurationSchema.safeParse(save).success, true);
  assert.equal(
    saveConfigurationSchema.safeParse({ ...save, expectedRevision: 0 }).success,
    false,
  );
});

test('alias derivation', () => {
  assert.equal(slugify('The Lost  City!'), 'the-lost-city');
  assert.equal(slugify('!!!'), 'reference');
  assert.equal(slugify('x'.repeat(100)).length, 48);
  assert.match(slugify('Café Noir'), /^[a-z0-9-]{1,48}$/);
  const taken = new Set<string>();
  const a = deriveAlias('Lore', taken);
  taken.add(a);
  const b = deriveAlias('lore', taken);
  taken.add(b);
  const c = deriveAlias('LORE', taken);
  assert.deepEqual([a, b, c], ['lore', 'lore-2', 'lore-3']);
});

test('collision suffix keeps the alias within 48 characters', () => {
  const long = 'y'.repeat(60);
  const first = deriveAlias(long, new Set());
  const second = deriveAlias(long, new Set([first]));
  assert.equal(first.length, 48);
  assert.equal(second.length, 48);
  assert.ok(second.endsWith('-2'));
});

test('STY-17 derived ids are deterministic, valid UUIDs, and domain-separated', () => {
  const actor = { userId: 'u1' };
  const story = deriveStoryId(actor, 'k');
  const op = deriveManagedCollectionOperationId(actor, 'k');
  assert.equal(story, deriveStoryId(actor, 'k'));
  assert.notEqual(story, op);
  assert.notEqual(story, deriveStoryId({ userId: 'u2' }, 'k'));
  assert.notEqual(story, deriveStoryId(actor, 'k2'));
  assert.match(
    story,
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.notEqual(
    deriveId(STORY_ID_LABEL, actor, 'k'),
    deriveId(MANAGED_COLLECTION_OPERATION_LABEL, actor, 'k'),
  );
  // Length prefixing: ("ab","c") differs from ("a","bc").
  assert.notEqual(
    deriveId('l', { userId: 'ab' }, 'c'),
    deriveId('l', { userId: 'a' }, 'bc'),
  );
  assert.equal(createStorySchema.shape.operationId.safeParse(op).success, true);
});

test('request digest is deterministic, order-insensitive for keys, and action-scoped', () => {
  const actor = { userId: 'u1' };
  const digest = (
    action: 'create-story' | 'save-configuration',
    who: { userId: string },
    input: unknown,
  ) => intentDigest(requestIntent(action, who, input));
  const d1 = digest('create-story', actor, { a: 1, b: [1, 2] });
  assert.equal(d1, digest('create-story', actor, { b: [1, 2], a: 1 }));
  assert.match(d1, /^[0-9a-f]{64}$/);
  assert.notEqual(d1, digest('save-configuration', actor, { a: 1, b: [1, 2] }));
  assert.notEqual(
    d1,
    digest('create-story', { userId: 'u2' }, { a: 1, b: [1, 2] }),
  );
  assert.notEqual(d1, digest('create-story', actor, { a: 1, b: [2, 1] }));
});

test('intent is canonical JSON and its digest is the sha256 of it', () => {
  const actor = { userId: 'u1' };
  const i1 = requestIntent('create-story', actor, { b: 1, a: 'x\0' });
  assert.equal(i1, requestIntent('create-story', actor, { a: 'x\0', b: 1 }));
  assert.equal(
    intentDigest(i1),
    createHash('sha256').update(i1, 'utf8').digest('hex'),
  );
  assert.ok(i1.includes('\\u0000'));
  assert.notEqual(
    i1,
    requestIntent('save-configuration', actor, { b: 1, a: 'x\0' }),
  );
});

test('direction encoding round-trips exactly', () => {
  for (const d of [
    '',
    'a"b\\c\n\t\u2028',
    'x\0y',
    '\u{1F600}',
    '\0'.repeat(24000),
  ]) {
    assert.equal(decodeDirection(encodeDirection(d)), d);
  }
  assert.equal(encodeDirection('\0'.repeat(24000)).length, 144002);
  assert.throws(() => decodeDirection('7'));
});

test('AuthorityDenied shape', () => {
  const error = new AuthorityDenied();
  assert.equal(error.name, 'AuthorityDenied');
  assert.ok(error instanceof Error);
});

test('requireCurrentParticipant validates its input before any query', async () => {
  const { db } = scriptedDatabase();
  await db.transaction(async (tx) => {
    await assert.rejects(() =>
      storyServices.participants.requireCurrent(tx, {
        storyId: 'nope',
        userId: 'u',
        capability: 'read',
      }),
    );
    const unknownCapability: unknown = 'admin';
    await assert.rejects(() =>
      Promise.resolve(
        Reflect.apply(
          storyServices.participants.requireCurrent.bind(
            storyServices.participants,
          ),
          undefined,
          [
            tx,
            { storyId: uuid(3), userId: 'u', capability: unknownCapability },
          ],
        ),
      ),
    );
  });
});

test('operation key and actor id refuse NUL and lone surrogates', async () => {
  const { keySchema, actorSchema } =
    await import('../../src/story/operation.schema.js');
  assert.equal(keySchema.safeParse('k\0').success, false);
  assert.equal(keySchema.safeParse('k\ud800').success, false);
  assert.equal(keySchema.safeParse('ok-key').success, true);
  assert.equal(actorSchema.safeParse({ userId: 'u\0' }).success, false);
  assert.equal(actorSchema.safeParse({ userId: 'u\udc00' }).success, false);
});

const template = {
  kind: 'template' as const,
  pin: { key: 'bell', version: 1, digest: 'a'.repeat(64) },
};

test('intent is version 2', () => {
  assert.equal(
    requestIntent('create-story', { userId: 'u1' }, { a: 1 }),
    '{"action":"create-story","actor":"u1","input":{"a":1},"v":2}',
  );
  assert.match(
    requestIntent('save-configuration', { userId: 'u1' }, {}),
    /"v":2}$/,
  );
});

/** Every creative field a request once could carry, and one nobody ever named. */
const otherCreativeFields = [
  { creativeSettings: { overrides: {}, inventionPreset: 'open-world' } },
  { inventionPreset: 'open-world' },
  { tone: 'wry' },
  { origin: template },
  { template_key: 'bell' },
];

test('STY-8 a creation or save that carries any other creative field is refused before any query', async () => {
  const { db } = scriptedDatabase();
  const save = {
    storyId: uuid(3),
    expectedRevision: 1,
    key: 'k',
    direction: '',
    references: [],
  };
  assert.equal(createStorySchema.safeParse(base).success, true);
  assert.equal(saveConfigurationSchema.safeParse(save).success, true);
  for (const extra of otherCreativeFields) {
    const created = await db.transaction((tx) =>
      storyServices.creation.createInTransaction(
        tx,
        { userId: 'u1' },
        { ...base, ...extra },
      ),
    );
    assert.equal(created.kind, 'invalid-input', JSON.stringify(extra));
    const saved = await createStoryServices(db).configurations.save(
      { userId: 'u1' },
      { ...save, ...extra },
    );
    assert.equal(saved.kind, 'invalid-input', JSON.stringify(extra));
  }
});

test('STY-9 a configuration revision is written with its storyteller prompt exactly, or with none', async () => {
  const written: Statement[] = [];
  const { db } = scriptedDatabase([
    {
      statement: 'insert into "story_configuration" ',
      values: [uuid(3), '"go"'],
      times: 2,
      answer: (statement) => {
        written.push(statement);
        return [];
      },
    },
    {
      statement: 'insert into "story_configuration_reference"',
      values: [uuid(11), 'lore'],
      times: 1,
    },
  ]);
  const revision = {
    storyId: uuid(3),
    revision: 1,
    profileId: pin.profileId,
    profileRevisionId: pin.revisionId,
    direction: 'go',
  };
  await db.transaction(async (tx) => {
    await new ConfigurationRepository().insert(tx, {
      ...revision,
      storytellerPrompt: ' Speak like a pirate.\n',
      references: [{ collectionId: uuid(11), edition: 0, alias: 'lore' }],
    });
    await new ConfigurationRepository().insert(tx, {
      ...revision,
      storytellerPrompt: null,
      references: [],
    });
  });
  assert.ok(written[0]?.values.includes(' Speak like a pirate.\n'));
  assert.ok(!written[1]?.values.includes(' Speak like a pirate.\n'));
});
