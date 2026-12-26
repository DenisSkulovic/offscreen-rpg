import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { parseManifest } from '../../test/fixtures/manifest.js';
import type { ProfileRoot } from '../profiles/profile.types.js';
import type { PreparedSkill } from '../skills/skill.types.js';
import { builtinManifestSchema } from './builtin-manifest.schema.js';
import type { PreparedBuiltinProfile } from './builtin.types.js';
import {
  checkPreparedRelease,
  decideAvailabilityChange,
  decideRecordedRelease,
  readReleaseContent,
} from './publication.rules.js';

const body = 'Narrate plainly.\n';
const skill = (name: string, digest: string): PreparedSkill => ({
  name,
  digest,
  tree: { entries: {} },
  blobs: [],
});
const beats = skill('scene-beats', 'a'.repeat(64));
const tags = skill('voice-tags', 'b'.repeat(64));
const manifest = parseManifest({
  profileByteLength: Buffer.byteLength(body),
  profileBodySha256: createHash('sha256').update(body).digest('hex'),
});
const prepared: PreparedBuiltinProfile = {
  manifest,
  body,
  skills: [beats, tags],
};

test('STL-25 publication integrity: an invalid body, or a body or skill set that does not match the manifest, is refused', () => {
  assert.deepEqual(checkPreparedRelease(prepared), { manifest });
  const cases: [string, PreparedBuiltinProfile, string][] = [
    [
      'valid other body',
      { ...prepared, body: `${body}More.\n` },
      'body-mismatch',
    ],
    [
      'same length, other bytes',
      { ...prepared, body: body.replace('a', 'e') },
      'body-mismatch',
    ],
    [
      'other declared length',
      {
        ...prepared,
        manifest: { ...manifest, profileByteLength: body.length + 1 },
      },
      'body-mismatch',
    ],
    ['blank body', { ...prepared, body: '  \n' }, 'invalid-content'],
    ['NUL in the body', { ...prepared, body: 'a\0b' }, 'invalid-content'],
    ['missing skill', { ...prepared, skills: [tags] }, 'skill-mismatch'],
    [
      'extra skill',
      {
        ...prepared,
        skills: [beats, tags, skill('extra', 'c'.repeat(64))],
      },
      'skill-mismatch',
    ],
    [
      'duplicate skill',
      { ...prepared, skills: [beats, beats] },
      'skill-mismatch',
    ],
    [
      'other tree, same name',
      { ...prepared, skills: [skill('scene-beats', 'c'.repeat(64)), tags] },
      'skill-mismatch',
    ],
    [
      'duplicate manifest skill name',
      {
        ...prepared,
        manifest: {
          ...manifest,
          skills: [...manifest.skills.slice(0, 1), ...manifest.skills],
        },
      },
      'invalid-manifest',
    ],
  ];
  for (const [label, release, refusal] of cases) {
    assert.deepEqual(checkPreparedRelease(release), { refusal }, label);
  }
});

test('STL-25 release content follows the custom save contract, its skills sorted and no presentation', () => {
  const ids = new Map([
    ['scene-beats', '00000000-0000-4000-8000-000000000002'],
    ['voice-tags', '00000000-0000-4000-8000-000000000001'],
  ]);
  assert.deepEqual(readReleaseContent(manifest, body, ids), {
    name: 'Novelist',
    description: 'Plain third-person narration.',
    body,
    presentation: {},
    skillVersionIds: [
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ],
  });
  assert.equal(readReleaseContent(manifest, body, new Map()), undefined);
});

test('STL-23 STL-70 a recorded sequence replays under the same digest and conflicts under another', () => {
  const release = {
    profileId: 'p',
    sourceSequence: 2,
    manifestDigest: 'digest',
  };
  assert.deepEqual(
    decideRecordedRelease(release, {
      manifestDigest: 'digest',
      revisionId: 'r',
    }),
    { status: 'replayed', ...release, revisionId: 'r' },
  );
  assert.deepEqual(
    decideRecordedRelease(release, {
      manifestDigest: 'other',
      revisionId: 'r',
    }),
    { status: 'refused', code: 'conflict' },
  );
});

test('STL-28 STL-43 archive or restore changes only the key own built-in root that is in another state', () => {
  const root: ProfileRoot = {
    id: 'p',
    kind: 'builtin',
    builtinKey: 'novelist',
    isPublic: false,
    isArchived: false,
    createdAt: '',
  };
  const expected = { profileId: 'p', key: 'novelist', archived: true };
  assert.equal(decideAvailabilityChange(undefined, expected), 'not-found');
  assert.equal(decideAvailabilityChange(root, expected), 'change');
  assert.equal(
    decideAvailabilityChange(root, { ...expected, archived: false }),
    'unchanged',
  );
  for (const patch of [
    { kind: 'custom' as const },
    { builtinKey: 'other' },
    { id: 'q' },
  ]) {
    assert.equal(
      decideAvailabilityChange({ ...root, ...patch }, expected),
      'integrity',
      JSON.stringify(patch),
    );
  }
});

// Tests run from the package folder.
const SHIPPED = resolve('../../../content/storyteller');
const shipped = () =>
  readdirSync(join(SHIPPED, 'profiles')).map((key) => {
    const folder = join(SHIPPED, 'profiles', key);
    const own = builtinManifestSchema.parse(
      JSON.parse(readFileSync(join(folder, 'profile.json'), 'utf8')),
    );
    const text = readFileSync(join(folder, own.profileFile), 'utf8');
    return { key, prepared: { manifest: own, body: text, skills: [] } };
  });

test('STL-4 every checked-in built-in is a release its manifest tells the truth about', () => {
  const profiles = shipped();
  assert.ok(profiles.length > 0);
  for (const { key, prepared: checkedIn } of profiles) {
    assert.equal(checkedIn.manifest.key, key);
    // A stale value is regenerated from the actual length and digest of the body.
    assert.deepEqual(
      checkPreparedRelease(checkedIn),
      { manifest: checkedIn.manifest },
      key,
    );
  }
});

test('STL-8 no checked-in built-in Storyteller carries a skill', () => {
  for (const { key, prepared: checkedIn } of shipped()) {
    assert.deepEqual(checkedIn.manifest.skills, [], key);
  }
  assert.equal(existsSync(join(SHIPPED, 'skills')), false);
});
