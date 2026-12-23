import assert from 'node:assert/strict';
import { test } from 'node:test';
import { body, id, profileId } from '../../test/fixtures/scripted-profiles.js';
import { bodySha256 } from '../profiles/profile-identity.rules.js';
import {
  DEFAULT_BUILTIN_KEY,
  decideDefaultProfile,
} from './default-profile.rules.js';

const row = {
  profileId,
  kind: 'builtin' as const,
  builtinKey: 'novelist',
  isArchived: false,
  headRevisionId: id(2),
  name: 'Novelist',
  description: 'd',
  body,
  bodySha256: bodySha256(body),
  presentation: { accent: 'red' },
};

test('STL-19 the default key is novelist', () => {
  assert.equal(DEFAULT_BUILTIN_KEY, 'novelist');
});

test('STL-19 the default carries the pin of the head and no instructions', () => {
  assert.deepEqual(decideDefaultProfile(row), {
    status: 'available',
    pin: { profileId, revisionId: id(2) },
    kind: 'builtin',
    builtinKey: 'novelist',
    name: 'Novelist',
    description: 'd',
    presentation: { accent: 'red' },
  });
});

test('STL-19 the default is unavailable when the built-in is absent, archived or its body does not match', () => {
  const unavailable = { status: 'unavailable' };
  assert.deepEqual(decideDefaultProfile(undefined), unavailable);
  assert.deepEqual(
    decideDefaultProfile({ ...row, isArchived: true }),
    unavailable,
  );
  assert.deepEqual(
    decideDefaultProfile({ ...row, body: 'Other.' }),
    unavailable,
  );
});
