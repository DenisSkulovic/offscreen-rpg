import assert from 'node:assert/strict';
import { test } from 'node:test';
import { id } from '../../test/fixtures/scripted.js';
import {
  actorSchema,
  createStorySchema,
  keySchema,
  saveConfigurationSchema,
} from './operation.schema.js';

const pin = { profileId: id(1), revisionId: id(2) };
const ref = (n: number) => ({ collectionId: id(10 + n), edition: 0 });
const refId = (n: number) => id(10 + n);
const base = {
  operationId: 'key-1',
  title: 'A story',
  profile: pin,
  direction: 'go',
  references: [] as unknown[],
};
const save = {
  storyId: id(3),
  expectedRevision: 1,
  key: 'k',
  direction: '',
  references: [] as unknown[],
};
const creates = (fields: object) =>
  createStorySchema.safeParse({ ...base, ...fields }).success;
const saves = (fields: object) =>
  saveConfigurationSchema.safeParse({ ...save, ...fields }).success;

test('STY-11 create input: at most four references', () => {
  assert.equal(creates({ references: [1, 2, 3, 4].map(refId) }), true);
  assert.equal(creates({ references: [1, 2, 3, 4, 5].map(refId) }), false);
});

test('STY-18 save input: at most four references, each collection once', () => {
  assert.equal(saves({ references: [1, 2, 3, 4].map(ref) }), true);
  assert.equal(saves({ references: [1, 2, 3, 4, 5].map(ref) }), false);
  assert.equal(
    saves({ references: [ref(1), { ...ref(1), edition: 1 }] }),
    false,
  );
});

test('STY-11 duplicate collection in references is rejected', () => {
  assert.equal(creates({ references: [refId(1), refId(1)] }), false);
});

test('STY-11 STY-46 direction bound is exactly 24000 UTF-16 units, at creation and save', () => {
  for (const ok of [
    (direction: string) => creates({ direction }),
    (direction: string) => saves({ direction }),
  ]) {
    assert.equal(ok('a'.repeat(24000)), true);
    assert.equal(ok('a'.repeat(24001)), false);
    // 12000 astral code points are 24000 units; 12001 are 24002.
    assert.equal(ok('\u{1F600}'.repeat(12000)), true);
    assert.equal(ok('\u{1F600}'.repeat(12001)), false);
    assert.equal(ok('\ud800'), false, 'lone surrogate');
    assert.equal(ok('a\0b'), true, 'NUL is valid scalar text');
  }
});

test('STY-11 a title is 1 to 200 code points, well formed and without NUL', () => {
  assert.equal(creates({ title: 'a' }), true);
  assert.equal(creates({ title: '\u{1F600}'.repeat(200) }), true);
  for (const title of ['', '\u{1F600}'.repeat(201), 'a\0', 'a\ud800']) {
    assert.equal(creates({ title }), false, JSON.stringify(title.slice(0, 8)));
  }
});

test('STY-9 a storyteller prompt outside the bound of a profile body is invalid input', () => {
  const ok = (storytellerPrompt: string) => creates({ storytellerPrompt });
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

test('STY-11 STY-15 the profile is an exact pin or the literal default', () => {
  assert.equal(creates({ profile: 'default' }), true);
  for (const profile of [
    'Default',
    { profileId: id(1) },
    { ...pin, profileId: 'x' },
    undefined,
  ]) {
    assert.equal(creates({ profile }), false, JSON.stringify(profile));
  }
});

test('STY-12 STY-21 strict schemas reject client alias, alreadyAdopted and unknown fields', () => {
  assert.equal(creates({ references: [{ ...ref(1), alias: 'mine' }] }), false);
  assert.equal(
    creates({ references: [{ ...ref(1), alreadyAdopted: true }] }),
    false,
  );
  assert.equal(saves({ references: [{ ...ref(1), alias: 'mine' }] }), false);
  assert.equal(
    saves({ references: [{ ...ref(1), alreadyAdopted: true }] }),
    false,
  );
  assert.equal(saves({ extra: 1 }), false);
});

test('STY-18 save input: pin is optional, the revision a positive 32-bit integer, the story a UUID', () => {
  assert.equal(saves({}), true);
  assert.equal(saves({ profilePin: pin }), true);
  assert.equal(saves({ expectedRevision: 2_147_483_647 }), true);
  for (const expectedRevision of [0, 1.5, 2_147_483_648]) {
    assert.equal(saves({ expectedRevision }), false, String(expectedRevision));
  }
  assert.equal(saves({ storyId: 'nope' }), false);
});

test('STY-18 a saved reference names an edition from 0 to the 32-bit maximum', () => {
  const at = (edition: number) =>
    saves({ references: [{ ...ref(1), edition }] });
  assert.equal(at(0), true);
  assert.equal(at(2_147_483_647), true);
  assert.equal(at(-1), false);
  assert.equal(at(1.5), false);
  assert.equal(at(2_147_483_648), false);
});

test('STY-17 STY-46 a client key is 1 to 128 characters, at creation and save', () => {
  for (const ok of [
    (key: string) => creates({ operationId: key }),
    (key: string) => saves({ key }),
  ]) {
    assert.equal(ok('k'.repeat(128)), true);
    assert.equal(ok('k'.repeat(129)), false);
    assert.equal(ok(''), false);
  }
});

test('STY-46 STY-47 operation key and actor id refuse NUL and lone surrogates', () => {
  assert.equal(keySchema.safeParse('k\0').success, false);
  assert.equal(keySchema.safeParse('k\ud800').success, false);
  assert.equal(keySchema.safeParse('ok-key').success, true);
  assert.equal(actorSchema.safeParse({ userId: 'u\0' }).success, false);
  assert.equal(actorSchema.safeParse({ userId: 'u\udc00' }).success, false);
});

test('STY-47 an actor is a user id of 1 to 256 characters and nothing else', () => {
  const ok = (value: unknown) => actorSchema.safeParse(value).success;
  assert.equal(ok({ userId: 'u'.repeat(256) }), true);
  assert.equal(ok({ userId: 'u'.repeat(257) }), false);
  assert.equal(ok({ userId: '' }), false);
  assert.equal(ok({ userId: 'u', role: 'admin' }), false);
});
