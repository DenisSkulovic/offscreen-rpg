import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseManifest } from '../../test/fixtures/manifest.js';
import { canonicalDigest, canonicalJson } from '../canonical.rules.js';
import {
  PROFILE_ROOT_NAMESPACE,
  requestDigest,
  uuidV5,
} from '../profiles/profile-identity.rules.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from './builtin-identity.rules.js';

const pair = [
  { name: 'alpha', sourceVersion: '1', treeDigest: 'c'.repeat(64) },
  { name: 'beta', sourceVersion: '2', treeDigest: 'd'.repeat(64) },
];

test('STL-23 release digest is stable under skill order', () => {
  const forward = parseManifest({ skills: pair });
  const reversed = parseManifest({ skills: [pair[1], pair[0]] });
  assert.equal(builtinReleaseDigest(forward), builtinReleaseDigest(reversed));
});

test('STL-23 the release digest keeps the version 1 layout, the creative-defaults place always null', () => {
  const manifest = parseManifest({ skills: [pair[1], pair[0]] });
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
      [
        ['alpha', '1', 'c'.repeat(64)],
        ['beta', '2', 'd'.repeat(64)],
      ],
    ]),
  );
});

test('STL-43 builtinRootId is stable for its key and differs from a custom root id with the same key text', () => {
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
  assert.equal(builtinRootId(key), builtinRootId(key));
  assert.notEqual(builtinRootId(key), builtinRootId('dramatist'));
});
