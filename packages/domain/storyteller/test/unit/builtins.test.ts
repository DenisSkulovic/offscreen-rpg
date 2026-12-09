import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  builtinManifestSchema,
  BUILTIN_MANIFEST_SCHEMA_ID,
} from '../../src/builtins/manifest.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from '../../src/builtins/digest.js';
import { canonicalJson } from '../../src/canonical.js';
import {
  PROFILE_ROOT_NAMESPACE,
  normalizeContent,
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
  creativeDefaults: null,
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

test('manifest schema id documents the strict v1 shape', () => {
  assert.equal(BUILTIN_MANIFEST_SCHEMA_ID, 'offscreen.storyteller-builtin.v1');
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

test('release digest changes when only creativeDefaults changes', () => {
  const without = parseManifest({ creativeDefaults: null });
  const withTone = parseManifest({
    creativeDefaults: {
      tone: { tags: ['dry'] },
    },
  });
  assert.notEqual(
    builtinReleaseDigest(without),
    builtinReleaseDigest(withTone),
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
          creativeDefaults: null,
        },
      }),
    ]),
  );
  assert.notEqual(builtinRootId(key), customId);
});

test('manifest and custom content share name, description and creative-default rules', () => {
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
    { creativeDefaults: { tone: { tags: ['wry', 'wry'] } } },
    { creativeDefaults: { pace: 'fast' } },
  ]) {
    assert.equal(manifest(patch).success, false, JSON.stringify(patch));
    assert.equal(custom(patch).success, false, JSON.stringify(patch));
  }
  for (const creativeDefaults of [
    undefined,
    null,
    {},
    { dramaticRhythm: { policy: 'quiet' } },
  ]) {
    const fromManifest = manifest({ creativeDefaults });
    const fromCustom = custom({ creativeDefaults });
    assert.ok(fromManifest.success && fromCustom.success);
    assert.equal(
      canonicalJson(fromManifest.data.creativeDefaults),
      canonicalJson(normalizeContent(fromCustom.data).creativeDefaults ?? null),
    );
  }
});
