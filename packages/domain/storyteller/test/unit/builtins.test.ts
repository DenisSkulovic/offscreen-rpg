import assert from 'node:assert/strict';
import { test } from 'node:test';
import { builtinManifestSchema } from '../../src/builtins/manifest.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from '../../src/builtins/digest.js';
import { canonicalDigest, canonicalJson } from '../../src/canonical.js';
import {
  PROFILE_ROOT_NAMESPACE,
  profileContentSchema,
  requestDigest,
  uuidV5,
} from '../../src/profiles/schemas.js';

const baseManifest = {
  key: 'novelist',
  sourceSequence: 1,
  name: 'Novelist',
  description: 'Plain third-person narration.',
  profileFile: 'PROFILE.md',
  profileByteLength: 24,
  profileBodySha256:
    '0000000000000000000000000000000000000000000000000000000000000001',
  skills: [
    {
      name: 'scene-beats',
      sourceVersion: '1',
      treeDigest:
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
    {
      name: 'voice-tags',
      sourceVersion: '1',
      treeDigest:
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    },
  ],
};

const parseManifest = (patch: object) =>
  builtinManifestSchema.parse({ ...baseManifest, ...patch });

test('the manifest schema is strict', () => {
  assert.throws(() => parseManifest({ extra: true }));
});

test('release digest is stable under skill order', () => {
  const forward = parseManifest({
    skills: [
      {
        name: 'alpha',
        sourceVersion: '1',
        treeDigest:
          'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      },
      {
        name: 'beta',
        sourceVersion: '2',
        treeDigest:
          'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      },
    ],
  });
  const reversed = parseManifest({
    skills: [forward.skills[1], forward.skills[0]],
  });
  assert.equal(builtinReleaseDigest(forward), builtinReleaseDigest(reversed));
});

test('the release digest keeps the version 1 layout, the creative-defaults place always null', () => {
  const manifest = parseManifest({ skills: [] });
  assert.equal(
    builtinReleaseDigest(manifest),
    canonicalDigest([
      'offscreen-builtin-profile-v1',
      manifest.key,
      manifest.sourceSequence,
      manifest.name,
      manifest.description,
      null,
      manifest.profileByteLength,
      manifest.profileBodySha256,
      null,
      [],
    ]),
  );
});

test('builtinRootId differs from a custom root id with the same key text', () => {
  const key = 'novelist';
  const customId = uuidV5(
    PROFILE_ROOT_NAMESPACE,
    canonicalJson([
      'actor-1',
      'create',
      key,
      requestDigest('create', {
        content: {
          name: 'Novelist',
          description: '',
          body: 'Body',
          presentation: {},
          skillVersionIds: [],
        },
      }),
    ]),
  );
  assert.notEqual(builtinRootId(key), customId);
});

test('a release may carry no skill and no creative defaults', () => {
  const manifest = (patch: object) =>
    builtinManifestSchema.safeParse({ ...baseManifest, ...patch });
  assert.ok(manifest({ skills: [] }).success);
  assert.ok(!manifest({ creativeDefaults: null }).success);
});

test('manifest and custom content share name and description rules', () => {
  const custom = (patch: object) =>
    profileContentSchema.safeParse({
      name: 'Novelist',
      description: '',
      body: 'Narrate.',
      ...patch,
    });
  const manifest = (patch: object) =>
    builtinManifestSchema.safeParse({ ...baseManifest, ...patch });
  for (const patch of [
    { name: 'a\0b' },
    { name: '  ' },
    { name: 'n'.repeat(121) },
    { description: 'd'.repeat(513) },
  ]) {
    assert.equal(manifest(patch).success, false, JSON.stringify(patch));
    assert.equal(custom(patch).success, false, JSON.stringify(patch));
  }
});
