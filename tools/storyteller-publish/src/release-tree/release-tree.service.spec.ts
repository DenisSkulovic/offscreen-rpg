import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import {
  builtinReleaseDigest,
  createStorytellerServices,
  PROFILE_LIMITS,
} from '@offscreen/storyteller';
import { contentRoot, readManifest } from '../../test/fixtures/content.js';
import { ReleaseValidationError } from './release-tree.errors.js';
import { ReleaseTreeService } from './release-tree.service.js';
import { SourceFileClient } from './source-file.client.js';

const tree = new ReleaseTreeService(
  new SourceFileClient(),
  createStorytellerServices().skills,
);

test('PUB-1 STL-8 check over committed content/storyteller succeeds without a database', async () => {
  const validated = await tree.read(contentRoot);
  assert.equal(validated.ok, true);

  assert.equal(validated.profiles.length, 4);
  for (const profile of validated.profiles) {
    assert.deepEqual(profile.manifest.skills, []);
    assert.deepEqual(profile.skills, []);
  }

  for (const profile of validated.profiles) {
    const bodyBytes = Buffer.from(profile.body, 'utf8');
    assert.ok(bodyBytes.length <= PROFILE_LIMITS.bodyBytes);
    assert.ok(profile.manifest.name.length <= PROFILE_LIMITS.nameUnits);
    assert.ok(
      profile.manifest.description.length <= PROFILE_LIMITS.descriptionUnits,
    );
    const digest = builtinReleaseDigest(profile.manifest);
    assert.equal(digest, profile.manifestDigest);
  }
});

const BODY = 'profiles/novelist/PROFILE.md';
const MANIFEST = 'profiles/novelist/profile.json';

/** Validates the committed tree with some of its files edited, in memory. */
function validateEdited(
  t: TestContext,
  edits: Readonly<Record<string, string | Uint8Array>>,
) {
  editFiles(t, contentRoot, edits);
  return tree.read(contentRoot);
}

/** The novelist with another body, keeping the manifest honest. */
function novelistBody(bytes: Buffer) {
  const manifest = readManifest(join(contentRoot, MANIFEST));
  manifest.profileByteLength = bytes.length;
  manifest.profileBodySha256 = createHash('sha256').update(bytes).digest('hex');
  return { [BODY]: bytes, [MANIFEST]: JSON.stringify(manifest) };
}

test('PUB-2 a body that differs from its manifest is refused', async (t) => {
  const body = readFileSync(join(contentRoot, BODY), 'utf8');
  const validated = await validateEdited(t, { [BODY]: `${body}x` });
  assert.equal(validated.ok, false);
});

test('PUB-2 a manifest that declares another body digest is refused', async (t) => {
  const manifest = readManifest(join(contentRoot, MANIFEST));
  manifest.profileBodySha256 = '0'.repeat(64);
  const validated = await validateEdited(t, {
    [MANIFEST]: JSON.stringify(manifest),
  });
  assert.equal(validated.ok, false);
  assert.ok(validated.error instanceof ReleaseValidationError);
  assert.equal(validated.error.code, 'body-sha-mismatch');
});

test('PUB-4 a profile body keeps its BOM and exact reviewed bytes', async (t) => {
  const original = readFileSync(join(contentRoot, BODY));
  const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), original]);
  const validated = await validateEdited(t, novelistBody(bytes));
  assert.equal(validated.ok, true);
  const novelist = validated.profiles.find(
    (profile) => profile.manifest.key === 'novelist',
  );
  assert.ok(novelist);
  assert.equal(novelist.body.charCodeAt(0), 0xfeff);
  assert.deepEqual(Buffer.from(novelist.body, 'utf8'), bytes);
});

for (const [name, text] of [
  ['blank', '   \n\t'],
  ['blank after its BOM', '\ufeff  \n'],
] as const) {
  test(`PUB-4 a profile body that is ${name} is refused`, async (t) => {
    const validated = await validateEdited(t, novelistBody(Buffer.from(text)));
    assert.equal(validated.ok, false);
    assert.ok(validated.error instanceof ReleaseValidationError);
    assert.equal(validated.error.code, 'invalid-profile-body');
  });
}

for (const [name, extra] of [
  ['invalid UTF-8', Buffer.from([0xff])],
  ['an escaped NUL', Buffer.from('\\u0000')],
] as const) {
  test(`PUB-2 a manifest with ${name} is refused`, async (t) => {
    const bytes = readFileSync(join(contentRoot, MANIFEST));
    const marker = '"description": "';
    const at = bytes.indexOf(marker) + marker.length;
    assert.ok(at >= marker.length);
    const validated = await validateEdited(t, {
      [MANIFEST]: Buffer.concat([
        bytes.subarray(0, at),
        extra,
        bytes.subarray(at),
      ]),
    });
    assert.equal(validated.ok, false);
  });
}

for (const [name, profileFile] of [
  ['its parent folder', '../PROFILE.md'],
  ['an absolute path', '/PROFILE.md'],
] as const) {
  test(`PUB-3 a profile file named through ${name} is refused`, async (t) => {
    const manifest = readManifest(join(contentRoot, MANIFEST));
    manifest.profileFile = profileFile;
    const validated = await validateEdited(t, {
      [MANIFEST]: JSON.stringify(manifest),
    });
    assert.equal(validated.ok, false);
    assert.ok(validated.error instanceof ReleaseValidationError);
    assert.equal(validated.error.code, 'unsafe-source-path');
  });
}

for (const [code, manifest] of [
  ['invalid-manifest', () => '{'],
  [
    'key-mismatch',
    (committed) => JSON.stringify({ ...committed, key: 'other' }),
  ],
  [
    'body-length-mismatch',
    (committed) =>
      JSON.stringify({
        ...committed,
        profileByteLength: committed.profileByteLength + 1,
      }),
  ],
  [
    'missing-skill',
    (committed) =>
      JSON.stringify({
        ...committed,
        skills: [
          {
            name: 'absent-craft',
            sourceVersion: '1',
            treeDigest: 'a'.repeat(64),
          },
        ],
      }),
  ],
] satisfies [
  string,
  (committed: ReturnType<typeof readManifest>) => string,
][]) {
  test(`PUB-2 a tree whose manifest does not match it is refused as ${code}`, async (t) => {
    const committed = readManifest(join(contentRoot, MANIFEST));
    const validated = await validateEdited(t, {
      [MANIFEST]: manifest(committed),
    });
    assert.equal(validated.ok, false);
    assert.ok(
      validated.error instanceof ReleaseValidationError,
      String(validated.error),
    );
    assert.equal(validated.error.code, code);
  });
}

test('PUB-4 a profile body with a NUL byte is refused', async (t) => {
  const validated = await validateEdited(t, novelistBody(Buffer.from('a\0b')));
  assert.equal(validated.ok, false);
  assert.ok(validated.error instanceof ReleaseValidationError);
  assert.equal(validated.error.code, 'nul-byte');
});
