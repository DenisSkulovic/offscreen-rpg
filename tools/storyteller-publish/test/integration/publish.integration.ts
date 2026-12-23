// The release tree on real files, the skills folder and the command as a process.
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
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { LocalSkillSource } from '@mastra/core/workspace';
import { createStorytellerServices } from '@offscreen/storyteller';
import { ReleaseValidationError } from '../../src/release-tree/release-tree.errors.js';
import { ReleaseTreeService } from '../../src/release-tree/release-tree.service.js';
import { SourceFileClient } from '../../src/release-tree/source-file.client.js';
import { contentRoot, packageRoot, readManifest } from '../fixtures/content.js';

const files = new SourceFileClient();
const tree = new ReleaseTreeService(files, createStorytellerServices().skills);
const cliPath = join(packageRoot, 'dist/src/cli.js');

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

test('PUB-1 STL-8 the check command prints one line for each committed built-in', () => {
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
  const prepared = await createStorytellerServices().skills.prepare(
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

test('PUB-2 a release tree with no skills folder is accepted, and a manifest skill must be in it', async () => {
  const base = await treeWithSkill();
  try {
    assert.equal((await tree.read(base)).ok, true);
    rmSync(join(base, 'skills'), { recursive: true, force: true });
    const missing = await tree.read(base);
    assert.equal(missing.ok, false);
    assert.ok(missing.error instanceof ReleaseValidationError);
    assert.equal(missing.error.code, 'missing-skill');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('PUB-2 a skill folder that does not match its manifest is refused', async () => {
  const freshFixture = () => treeWithSkill();

  const renameBase = await freshFixture();
  try {
    cpSync(
      join(renameBase, 'skills/fixture-craft'),
      join(renameBase, 'skills/renamed-craft'),
      { recursive: true },
    );
    rmSync(join(renameBase, 'skills/fixture-craft'), { recursive: true });
    const rename = await tree.read(renameBase);
    assert.equal(rename.ok, false);
  } finally {
    rmSync(renameBase, { recursive: true, force: true });
  }

  const nulBase = await freshFixture();
  try {
    const skillMd = join(nulBase, 'skills/fixture-craft/SKILL.md');
    const text = readFileSync(skillMd, 'utf8');
    writeFileSync(skillMd, text.replace('\n# ', '\n\0# '), 'utf8');
    const nul = await tree.read(nulBase);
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
    const digestMismatch = await tree.read(digestBase);
    assert.equal(digestMismatch.ok, false);
    assert.match(digestMismatch.error.message, /treeDigest|digest/i);
  } finally {
    rmSync(digestBase, { recursive: true, force: true });
  }
});

test('PUB-3 profile source reads are confined to the profile tree', async (t) => {
  const cases = [
    'nested-file',
    'parent-escape',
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
        const result = await tree.read(root);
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

test('PUB-3 the contained reader keeps the empty and size bounds', async () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'storyteller-bounds-')));
  try {
    writeFileSync(join(base, 'empty'), '');
    writeFileSync(join(base, 'exact'), 'abcd');
    assert.equal(
      (await files.readBoundedBytes(base, 'exact', 4)).toString(),
      'abcd',
    );
    await assert.rejects(files.readBoundedBytes(base, 'exact', 3), {
      code: 'file-too-large',
    });
    await assert.rejects(files.readBoundedBytes(base, 'empty', 4), {
      code: 'empty-file',
    });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('PUB-5 publish fails fast on invalid content before database env is required', () => {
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

test('PUB-8 an unreachable database is definitive nonpublication: diagnostics, no error text, nonzero exit', () => {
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

test('PUB-7 an unreachable database leaves an archived built-in unchanged and says so', () => {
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
