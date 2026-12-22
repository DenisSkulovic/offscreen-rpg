import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { builtinReleaseDigest, PROFILE_LIMITS } from '@offscreen/storyteller';
import { parseArgs } from '../src/args.js';
import type { publicationSteps } from '../src/outcome.js';
import {
  availabilityOutcome,
  publishAll,
  publishProfile,
} from '../src/outcome.js';
import {
  readBoundedBytes,
  ReleaseValidationError,
} from '../src/read-bounded.js';
import { validateReleaseTree } from '../src/validate-release-tree.js';
import { contentRoot, readManifest } from './fixtures/content.js';

test('STL-8 check over committed content/storyteller succeeds without a database', async () => {
  const validated = await validateReleaseTree(contentRoot);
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
  return validateReleaseTree(contentRoot);
}

/** The novelist with another body, keeping the manifest honest. */
function novelistBody(bytes: Buffer) {
  const manifest = readManifest(join(contentRoot, MANIFEST));
  manifest.profileByteLength = bytes.length;
  manifest.profileBodySha256 = createHash('sha256').update(bytes).digest('hex');
  return { [BODY]: bytes, [MANIFEST]: JSON.stringify(manifest) };
}

test('a body that differs from its manifest is refused', async (t) => {
  const body = readFileSync(join(contentRoot, BODY), 'utf8');
  const validated = await validateEdited(t, { [BODY]: `${body}x` });
  assert.equal(validated.ok, false);
});

test('a manifest that declares another body digest is refused', async (t) => {
  const manifest = readManifest(join(contentRoot, MANIFEST));
  manifest.profileBodySha256 = '0'.repeat(64);
  const validated = await validateEdited(t, {
    [MANIFEST]: JSON.stringify(manifest),
  });
  assert.equal(validated.ok, false);
  assert.ok(validated.error instanceof ReleaseValidationError);
  assert.equal(validated.error.code, 'body-sha-mismatch');
});

test('a profile body keeps its BOM and exact reviewed bytes', async (t) => {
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
  test(`a profile body that is ${name} is refused`, async (t) => {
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
  test(`a manifest with ${name} is refused`, async (t) => {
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
  test(`a profile file named through ${name} is refused`, async (t) => {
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
  test(`a tree whose manifest does not match it is refused as ${code}`, async (t) => {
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

test('a file is read up to its bound, and an empty or a larger one is refused', async (t) => {
  const folder = join(contentRoot, 'profiles/novelist');
  editFiles(t, folder, { 'PROFILE.md': 'abcd', 'profile.json': '' });
  assert.equal(
    (await readBoundedBytes(folder, 'PROFILE.md', 4)).toString(),
    'abcd',
  );
  await assert.rejects(readBoundedBytes(folder, 'PROFILE.md', 3), {
    code: 'file-too-large',
  });
  await assert.rejects(readBoundedBytes(folder, 'profile.json', 4), {
    code: 'empty-file',
  });
});

test('a profile body with a NUL byte is refused', async (t) => {
  const validated = await validateEdited(t, novelistBody(Buffer.from('a\0b')));
  assert.equal(validated.ok, false);
  assert.ok(validated.error instanceof ReleaseValidationError);
  assert.equal(validated.error.code, 'nul-byte');
});

test('an out-of-bounds operator or source ref, a bad key and an unknown argument or command are refused', () => {
  const publish = ['publish', 'dir', '--operator'];
  for (const [args, message] of [
    [['publish', 'dir'], /publish requires --operator/],
    [[...publish, 'o'.repeat(249)], /--operator must be at most 248/],
    [[...publish, 'ops', '--source-ref', ''], /--source-ref must be/],
    [[...publish, 'ops', '--source-ref', 'r'.repeat(257)], /--source-ref must/],
    [['archive', 'novelist'], /archive requires --operator/],
    [['restore', 'Novelist', '--operator', 'ops'], /invalid built-in key/],
    [
      ['archive', 'novelist', '--operator', 'ops', '--source-ref', 'x'],
      /unknown argument: --source-ref/,
    ],
    [['archive', 'novelist', '--operator', 'o'.repeat(249)], /at most 248/],
    [['retire', 'novelist', '--operator', 'ops'], /Usage:/],
    [['check'], /Usage:/],
  ] as const) {
    assert.throws(() => parseArgs([...args]), message);
  }
});

test('the largest operator and source ref are accepted', () => {
  assert.deepEqual(
    parseArgs([
      'publish',
      'dir',
      '--operator',
      'o'.repeat(248),
      '--source-ref',
      'r'.repeat(256),
    ]),
    {
      command: 'publish',
      target: 'dir',
      operator: 'o'.repeat(248),
      sourceRef: 'r'.repeat(256),
    },
  );
});

test('availability lines name the outcome, whether it changed, and the operator label', () => {
  const ok = (archived: boolean, changed: boolean) =>
    availabilityOutcome('novelist', 'ops', {
      status: 'ok',
      profileId: 'p',
      archived,
      changed,
    });
  assert.deepEqual(ok(true, true), {
    line: 'novelist archived changed=true operator="ops"',
    ok: true,
  });
  assert.deepEqual(ok(false, false), {
    line: 'novelist restored changed=false operator="ops"',
    ok: true,
  });
  assert.deepEqual(
    availabilityOutcome('ghost', 'ops', {
      status: 'refused',
      code: 'not-found',
    }),
    { line: 'ghost refused:not-found operator="ops"', ok: false },
  );
  assert.deepEqual(
    availabilityOutcome('novelist', 'ops', {
      status: 'unknown',
      failure: { phase: 'commit', sqlstate: '08006' },
    }),
    {
      line: 'novelist unknown phase=commit sqlstate=08006 operator="ops"',
      ok: false,
    },
  );
});

function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

/** The recovery tests inject every database step, so any statement is refused. */
const fakeDb = (): Db => scriptedDatabase().db;

test('the publish recovery path: an unknown outcome settles only on the exact release', async () => {
  const validated = await validateReleaseTree(contentRoot);
  assert.ok(validated.ok);
  const profile = must(
    validated.profiles.find(
      (candidate) => candidate.manifest.key === 'novelist',
    ),
    'the novelist profile',
  );
  const db = fakeDb();
  const context = { operator: 'ops', sourceRef: null };
  const unknown = () =>
    Promise.resolve({
      status: 'unknown',
      failure: { operation: 'profile', phase: 'commit', sqlstate: '08006' },
    } as const);
  const run = (
    readRelease: (typeof publicationSteps)['readRelease'],
    publish: (typeof publicationSteps)['publishBuiltinProfile'] = unknown,
  ) =>
    publishProfile(db, context, profile, {
      publishBuiltinProfile: publish,
      readRelease,
    });
  const found = (manifestDigest: string) => () =>
    Promise.resolve({
      profileId: 'p',
      revisionId: 'r',
      manifestDigest,
    });
  const reads: unknown[] = [];

  assert.deepEqual(
    await run((...args) => {
      reads.push(args.slice(1));
      return found(profile.manifestDigest)();
    }),
    {
      line: 'novelist replayed operation=profile phase=commit sqlstate=08006 readback=match',
      ok: true,
    },
  );
  assert.deepEqual(reads, [['novelist', profile.manifest.sourceSequence]]);
  assert.deepEqual(await run(() => Promise.resolve(undefined)), {
    line: 'novelist unknown operation=profile phase=commit sqlstate=08006 readback=absent',
    ok: false,
  });
  assert.deepEqual(await run(found('0'.repeat(64))), {
    line: 'novelist unknown operation=profile phase=commit sqlstate=08006 readback=mismatch',
    ok: false,
  });
  assert.deepEqual(
    await run(() =>
      Promise.reject(new Error('Failed query: select ... params: secret')),
    ),
    {
      line: 'novelist unknown operation=profile phase=commit sqlstate=08006 readback=failed',
      ok: false,
    },
  );
  // Definitive outcomes never read back.
  const noRead = () => Promise.reject(new Error('no readback'));
  assert.deepEqual(
    await run(noRead, () =>
      Promise.resolve({
        status: 'not-published',
        failure: { operation: 'profile', phase: 'rolled-back' },
      }),
    ),
    {
      line: 'novelist not-published operation=profile phase=rolled-back',
      ok: false,
    },
  );
  assert.deepEqual(
    await run(noRead, () =>
      Promise.resolve({
        status: 'refused',
        code: 'body-mismatch',
      }),
    ),
    { line: 'novelist refused:body-mismatch', ok: false },
  );
});

test('an unexpected publication error prints no message, fails the run and does not stop later profiles', async () => {
  const validated = await validateReleaseTree(contentRoot);
  assert.ok(validated.ok);
  const [first, second] = validated.profiles;
  const secret = 'SENTINEL-SECRET-postgres://admin:hunter2@db';
  const lines: string[] = [];
  const ok = await publishAll(
    fakeDb(),
    { operator: 'ops', sourceRef: null },
    validated.profiles.slice(0, 2),
    {
      report: (outcome) => lines.push(outcome.line),
      steps: {
        publishBuiltinProfile: (_db, _context, profile) => {
          if (profile.manifest.key === must(first).manifest.key) {
            return Promise.reject(
              new Error(`Failed query: insert ... params: ${secret}`, {
                cause: Object.assign(new Error(secret), { code: '23505' }),
              }),
            );
          }
          return Promise.resolve({
            status: 'published',
            profileId: 'p',
            revisionId: 'r',
            sourceSequence: profile.manifest.sourceSequence,
            manifestDigest: 'd',
          });
        },
        readRelease: () => Promise.reject(new Error('no readback')),
      },
    },
  );
  assert.equal(ok, false);
  assert.deepEqual(lines, [
    `${must(first).manifest.key} unexpected-error sqlstate=23505`,
    `${must(second).manifest.key} published`,
  ]);
  assert.doesNotMatch(lines.join('\n'), /SENTINEL|hunter2/);
});
