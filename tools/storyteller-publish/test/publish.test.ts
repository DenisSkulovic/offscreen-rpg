import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { LocalSkillSource } from '@mastra/core/workspace';
import {
  builtinManifestSchema,
  builtinReleaseDigest,
  prepareSkill,
  PROFILE_LIMITS,
  type BuiltinManifest,
} from '@offscreen/storyteller';
import {
  readBoundedBytes,
  ReleaseValidationError,
} from '../src/read-bounded.js';
import { validateReleaseTree } from '../src/validate-release-tree.js';
import type { publicationSteps } from '../src/outcome.js';
import {
  availabilityOutcome,
  publishAll,
  publishProfile,
} from '../src/outcome.js';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(testDir, '..', '..');
const repoRoot = join(packageRoot, '..', '..');
const contentRoot = join(repoRoot, 'content/storyteller');
const cliPath = join(packageRoot, 'dist/src/cli.js');

/** A committed manifest, checked against the Storyteller package's own schema. */
function readManifest(path: string): BuiltinManifest {
  return builtinManifestSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

function runCli(args: string[], env?: NodeJS.ProcessEnv) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    cwd: packageRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function runCliFails(args: string[], env?: NodeJS.ProcessEnv) {
  try {
    execFileSync(process.execPath, [cliPath, ...args], {
      cwd: packageRoot,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, ...env },
    });
    throw new Error('expected failure');
  } catch (error) {
    if (!(error instanceof Error)) {
      throw error;
    }
    const status: unknown = Reflect.get(error, 'status');
    if (typeof status !== 'number') {
      throw error;
    }
    const text = (stream: unknown) =>
      typeof stream === 'string' || Buffer.isBuffer(stream)
        ? stream.toString('utf8')
        : '';
    return {
      status,
      stderr: text(Reflect.get(error, 'stderr')),
      stdout: text(Reflect.get(error, 'stdout')),
    };
  }
}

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

  const output = runCli(['check', contentRoot]);
  const lines = output.trim().split('\n');
  assert.equal(lines.length, 4);
  for (const line of lines) {
    const item: unknown = JSON.parse(line);
    assert.ok(typeof item === 'object' && item !== null);
    assert.equal(Reflect.get(item, 'sourceSequence'), 2);
    const digest: unknown = Reflect.get(item, 'manifestDigest');
    assert.ok(typeof digest === 'string');
    assert.match(digest, /^[0-9a-f]{64}$/);
  }
});

/** The committed tree with a fixture skill of its own, named by the novelist's manifest. */
async function treeWithSkill(): Promise<string> {
  const base = mkdtempSync(join(tmpdir(), 'storyteller-publish-'));
  cpSync(contentRoot, base, { recursive: true });
  const dir = join(base, 'skills/fixture-craft');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'SKILL.md'),
    '---\nname: fixture-craft\ndescription: Craft guidance for a test.\n---\n# Craft\nWrite plainly.\n',
  );
  const prepared = await prepareSkill(
    new LocalSkillSource({ basePath: join(base, 'skills') }),
    'fixture-craft',
  );
  assert.ok(prepared.status === 'prepared');
  const manifestPath = join(base, 'profiles/novelist/profile.json');
  const manifest = readManifest(manifestPath);
  manifest.skills = [
    {
      name: 'fixture-craft',
      sourceVersion: '1',
      treeDigest: prepared.skill.digest,
    },
  ];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  return base;
}

test('a release tree with no skills folder is accepted, and a manifest skill must be in it', async () => {
  const base = await treeWithSkill();
  try {
    assert.equal((await validateReleaseTree(base)).ok, true);
    rmSync(join(base, 'skills'), { recursive: true, force: true });
    const missing = await validateReleaseTree(base);
    assert.equal(missing.ok, false);
    assert.ok(missing.error instanceof ReleaseValidationError);
    assert.equal(missing.error.code, 'missing-skill');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('negative fixtures are refused during validation without connecting', async () => {
  const freshFixture = () => treeWithSkill();

  const bodyBase = await freshFixture();
  try {
    const tamperBody = join(bodyBase, 'profiles/novelist/PROFILE.md');
    writeFileSync(tamperBody, readFileSync(tamperBody, 'utf8') + 'x', 'utf8');
    const bodyTamper = await validateReleaseTree(bodyBase);
    assert.equal(bodyTamper.ok, false);
  } finally {
    rmSync(bodyBase, { recursive: true, force: true });
  }

  const renameBase = await freshFixture();
  try {
    cpSync(
      join(renameBase, 'skills/fixture-craft'),
      join(renameBase, 'skills/renamed-craft'),
      { recursive: true },
    );
    rmSync(join(renameBase, 'skills/fixture-craft'), { recursive: true });
    const rename = await validateReleaseTree(renameBase);
    assert.equal(rename.ok, false);
  } finally {
    rmSync(renameBase, { recursive: true, force: true });
  }

  const nulBase = await freshFixture();
  try {
    const skillMd = join(nulBase, 'skills/fixture-craft/SKILL.md');
    const text = readFileSync(skillMd, 'utf8');
    writeFileSync(skillMd, text.replace('\n# ', '\n\0# '), 'utf8');
    const nul = await validateReleaseTree(nulBase);
    assert.equal(nul.ok, false);
    assert.match(nul.error.message, /NUL/i);
  } finally {
    rmSync(nulBase, { recursive: true, force: true });
  }

  const digestBase = await freshFixture();
  try {
    const manifestPath = join(digestBase, 'profiles/novelist/profile.json');
    const manifest = readManifest(manifestPath);
    manifest.skills = manifest.skills.map((skill) =>
      skill.name === 'fixture-craft'
        ? {
            ...skill,
            treeDigest: 'f'.repeat(64),
          }
        : skill,
    );
    writeFileSync(
      manifestPath,
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8',
    );
    const digestMismatch = await validateReleaseTree(digestBase);
    assert.equal(digestMismatch.ok, false);
    assert.match(digestMismatch.error.message, /treeDigest|digest/i);
  } finally {
    rmSync(digestBase, { recursive: true, force: true });
  }
});

/** Copy the committed tree and replace the novelist body, keeping the manifest honest. */
function fixtureWithNovelistBody(bytes: Buffer): string {
  const base = mkdtempSync(join(tmpdir(), 'storyteller-publish-'));
  cpSync(contentRoot, base, { recursive: true });
  const dir = join(base, 'profiles/novelist');
  writeFileSync(join(dir, 'PROFILE.md'), bytes);
  const manifestPath = join(dir, 'profile.json');
  const manifest = readManifest(manifestPath);
  manifest.profileByteLength = bytes.length;
  manifest.profileBodySha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return base;
}

test('a profile body keeps its BOM and exact reviewed bytes', async () => {
  const original = readFileSync(
    join(contentRoot, 'profiles/novelist/PROFILE.md'),
  );
  const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), original]);
  const base = fixtureWithNovelistBody(bytes);
  try {
    const validated = await validateReleaseTree(base);
    assert.equal(validated.ok, true);
    const novelist = validated.profiles.find(
      (profile) => profile.manifest.key === 'novelist',
    );
    assert.ok(novelist);
    assert.equal(novelist.body.charCodeAt(0), 0xfeff);
    const roundTrip = Buffer.from(novelist.body, 'utf8');
    assert.equal(roundTrip.length, novelist.manifest.profileByteLength);
    assert.equal(
      createHash('sha256').update(roundTrip).digest('hex'),
      novelist.manifest.profileBodySha256,
    );
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a blank profile body is refused before any database connection', async () => {
  for (const bytes of [
    Buffer.from('   \n\t', 'utf8'),
    Buffer.from('\ufeff  \n', 'utf8'),
  ]) {
    const base = fixtureWithNovelistBody(bytes);
    try {
      const validated = await validateReleaseTree(base);
      assert.equal(validated.ok, false);
      assert.ok(validated.error instanceof ReleaseValidationError);
      assert.equal(validated.error.code, 'invalid-profile-body');
      const failed = runCliFails(
        ['publish', base, '--operator', 'test-operator'],
        {
          DATABASE_URL: '',
        },
      );
      assert.notEqual(failed.status, 0);
      assert.match(failed.stderr, /invalid-profile-body/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }
});

test('profile source reads are confined to the profile tree', async (t) => {
  const cases = [
    'nested-file',
    'parent-escape',
    'absolute-path',
    'symlink-body',
    'symlink-directory',
    'symlink-manifest',
    'nonregular-body',
    'symlink-profiles',
    'symlink-profile',
  ] as const;
  for (const kind of cases) {
    await t.test(kind, async () => {
      const base = mkdtempSync(join(tmpdir(), 'storyteller-containment-'));
      try {
        const root = join(base, 'release');
        cpSync(contentRoot, root, { recursive: true });
        const profileDir = join(root, 'profiles/novelist');
        const manifestPath = join(profileDir, 'profile.json');
        const manifest = readManifest(manifestPath);
        const original = join(profileDir, manifest.profileFile);
        const outside = join(base, 'PROFILE.md');
        cpSync(original, outside);
        switch (kind) {
          case 'nested-file':
            mkdirSync(join(profileDir, 'nested'));
            cpSync(original, join(profileDir, 'nested/PROFILE.md'));
            manifest.profileFile = 'nested/PROFILE.md';
            break;
          case 'parent-escape':
            manifest.profileFile = relative(profileDir, outside);
            break;
          case 'absolute-path':
            manifest.profileFile = outside;
            break;
          case 'symlink-body':
            rmSync(original);
            symlinkSync(outside, original);
            break;
          case 'symlink-directory':
            symlinkSync(base, join(profileDir, 'alias'), 'dir');
            manifest.profileFile = 'alias/PROFILE.md';
            break;
          case 'symlink-manifest': {
            const outsideManifest = join(base, 'profile.json');
            cpSync(manifestPath, outsideManifest);
            rmSync(manifestPath);
            symlinkSync(outsideManifest, manifestPath);
            break;
          }
          case 'nonregular-body':
            rmSync(original);
            mkdirSync(original);
            break;
          case 'symlink-profiles': {
            const outsideProfiles = join(base, 'profiles');
            cpSync(join(root, 'profiles'), outsideProfiles, {
              recursive: true,
            });
            rmSync(join(root, 'profiles'), { recursive: true });
            symlinkSync(outsideProfiles, join(root, 'profiles'), 'dir');
            break;
          }
          case 'symlink-profile': {
            const outsideProfile = join(base, 'novelist');
            cpSync(profileDir, outsideProfile, { recursive: true });
            rmSync(profileDir, { recursive: true });
            symlinkSync(outsideProfile, profileDir, 'dir');
            break;
          }
        }
        if (
          kind !== 'symlink-manifest' &&
          kind !== 'symlink-profiles' &&
          kind !== 'symlink-profile'
        ) {
          writeFileSync(manifestPath, JSON.stringify(manifest), 'utf8');
        }
        const result = await validateReleaseTree(root);
        if (kind === 'nested-file') {
          assert.equal(result.ok, true);
        } else {
          assert.equal(result.ok, false);
          assert.ok(result.error instanceof ReleaseValidationError);
          assert.equal(result.error.code, 'unsafe-source-path');
        }
        if (kind === 'parent-escape') {
          const refused = runCliFails(
            ['publish', root, '--operator', 'test-operator'],
            { DATABASE_URL: '' },
          );
          assert.equal(refused.status, 1);
          assert.match(refused.stderr, /unsafe-source-path/);
          assert.equal(refused.stdout, '');
        }
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    });
  }
});

test('the contained reader keeps the empty and size bounds', async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'storyteller-bounds-')));
  try {
    writeFileSync(join(base, 'empty'), '');
    writeFileSync(join(base, 'exact'), 'abcd');
    assert.equal((await readBoundedBytes(base, 'exact', 4)).toString(), 'abcd');
    await assert.rejects(readBoundedBytes(base, 'exact', 3), {
      code: 'file-too-large',
    });
    await assert.rejects(readBoundedBytes(base, 'empty', 4), {
      code: 'empty-file',
    });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('publish fails fast on invalid content before database env is required', () => {
  const base = mkdtempSync(join(tmpdir(), 'storyteller-publish-cli-'));
  try {
    cpSync(contentRoot, base, { recursive: true });
    const manifestPath = join(base, 'profiles/novelist/profile.json');
    const manifest = readManifest(manifestPath);
    manifest.profileBodySha256 = '0'.repeat(64);
    writeFileSync(
      manifestPath,
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8',
    );

    const result = runCliFails(
      ['publish', base, '--operator', 'test-operator'],
      {
        DATABASE_URL: '',
      },
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /body-sha-mismatch|SHA/i);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('a manifest with invalid UTF-8 or an escaped NUL is refused', async () => {
  const refused = async (change: (bytes: Buffer) => Buffer) => {
    const base = mkdtempSync(join(tmpdir(), 'storyteller-publish-manifest-'));
    try {
      cpSync(contentRoot, base, { recursive: true });
      const path = join(base, 'profiles/novelist/profile.json');
      writeFileSync(path, change(readFileSync(path)));
      assert.equal((await validateReleaseTree(base)).ok, false);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  };
  const marker = '"description": "';
  const insert = (bytes: Buffer, extra: Buffer) => {
    const at = bytes.indexOf(marker) + marker.length;
    assert.ok(at >= marker.length);
    return Buffer.concat([bytes.subarray(0, at), extra, bytes.subarray(at)]);
  };
  await refused((bytes) => insert(bytes, Buffer.from([0xff])));
  await refused((bytes) => insert(bytes, Buffer.from('\\u0000')));
});

test('publish refuses an out-of-bounds operator or source ref', () => {
  for (const args of [
    ['--operator', 'o'.repeat(249)],
    ['--operator', 'test-operator', '--source-ref', ''],
    ['--operator', 'test-operator', '--source-ref', 'r'.repeat(257)],
  ]) {
    const result = runCliFails(['publish', contentRoot, ...args], {
      DATABASE_URL: '',
    });
    assert.match(result.stderr, /--(operator|source-ref) must be/);
  }
});

test('an unreachable database is definitive nonpublication: diagnostics, no error text, nonzero exit', () => {
  const result = runCliFails(
    ['publish', contentRoot, '--operator', 'test-operator'],
    { DATABASE_URL: 'postgres://nobody:x@127.0.0.1:1/none' },
  );
  assert.equal(result.status, 1);
  const lines = result.stdout.trim().split('\n');
  assert.deepEqual(
    lines.map((line) => line.split(' ')[0]),
    ['chronicler', 'earnest-absurdist', 'novelist', 'observer'],
  );
  for (const line of lines) {
    assert.match(
      line,
      /^[a-z-]+ not-published operation=profile phase=before-commit$/,
    );
  }
  assert.doesNotMatch(result.stdout + result.stderr, /nobody|127\.0\.0\.1/);
});

test('archive and restore parse a key and an operator, and refuse anything else', () => {
  for (const [args, message] of [
    [['archive', 'novelist'], /archive requires --operator/],
    [['restore', 'Novelist', '--operator', 'ops'], /invalid built-in key/],
    [
      ['archive', 'novelist', '--operator', 'ops', '--source-ref', 'x'],
      /unknown argument: --source-ref/,
    ],
    [['archive', 'novelist', '--operator', 'o'.repeat(249)], /at most 248/],
    [['retire', 'novelist', '--operator', 'ops'], /Usage:/],
  ] as const) {
    const result = runCliFails([...args], { DATABASE_URL: '' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
  }
  const unreachable = runCliFails(
    ['archive', 'novelist', '--operator', 'ops jane'],
    { DATABASE_URL: 'postgres://nobody:x@127.0.0.1:1/none' },
  );
  assert.equal(unreachable.status, 1);
  assert.equal(
    unreachable.stdout.trim(),
    'novelist not-changed phase=before-commit operator="ops jane"',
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

/** The recovery tests inject every database step, so the database is never touched; the double only has to type as a Db. */
function fakeDb(): Db {
  return scriptedDatabase((statement) => {
    throw new Error(`the database was touched: ${statement.text}`);
  }).db;
}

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
