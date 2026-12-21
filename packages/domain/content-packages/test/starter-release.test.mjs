import assert from 'node:assert/strict';
import {
  cp,
  mkdtemp,
  readFile,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { StarterReleaseError, readStarterRelease } from '../dist/index.js';

const maximumStarterBodyBytes = 256 * 1024;

const fixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'starter',
);
const bodyPath = 'templates/sample-template.md';

async function withCopy(run) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-starter-release-'));
  try {
    await cp(fixture, root, { recursive: true });
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('the fixture release reads and lists, and offers no pin resolution', async () => {
  const release = await readStarterRelease(fixture);
  assert.equal(Object.isFrozen(release), true);
  assert.equal(release.listTemplates().length, 1);
  assert.equal('text' in release.listTemplates()[0], false);
  assert.equal(release.getTemplate('sample-template').text.length > 0, true);
  assert.equal(release.getTemplate('missing'), undefined);
  assert.equal('resolveTemplate' in release, false);
});

test('one edited byte with an unchanged inventory is refused at read', async () => {
  await withCopy(async (root) => {
    await writeFile(
      join(root, bodyPath),
      'The tide went out and did not return!\n',
    );
    await assert.rejects(readStarterRelease(root), (error) => {
      assert.ok(error instanceof StarterReleaseError);
      assert.equal(error.code, 'release-mismatch');
      assert.match(
        error.message,
        /computed [0-9a-f]{64} but the inventory declares [0-9a-f]{64}/,
      );
      return true;
    });
  });
});

test('an item missing from the inventory is refused as unrecorded', async () => {
  await withCopy(async (root) => {
    const path = join(root, 'releases.json');
    const inventory = JSON.parse(await readFile(path, 'utf8'));
    inventory.entries = inventory.entries.filter(
      (entry) => entry.kind !== 'template',
    );
    await writeFile(path, JSON.stringify(inventory));
    await assert.rejects(
      readStarterRelease(root),
      (error) => error.code === 'release-unrecorded',
    );
  });
});

test('a delisted entry is hidden', async () => {
  await withCopy(async (root) => {
    const path = join(root, 'releases.json');
    const inventory = JSON.parse(await readFile(path, 'utf8'));
    for (const entry of inventory.entries) entry.listed = false;
    await writeFile(path, JSON.stringify(inventory));
    const release = await readStarterRelease(root);
    assert.equal(release.listTemplates().length, 0);
    assert.equal(release.getTemplate('sample-template'), undefined);
  });
});

test('a duplicate inventory entry is refused', async () => {
  await withCopy(async (root) => {
    const path = join(root, 'releases.json');
    const inventory = JSON.parse(await readFile(path, 'utf8'));
    inventory.entries.push({ ...inventory.entries[0] });
    await writeFile(path, JSON.stringify(inventory));
    await assert.rejects(readStarterRelease(root));
  });
});

test('a symlinked body is refused', async () => {
  await withCopy(async (root) => {
    const target = join(root, 'outside.md');
    await writeFile(target, 'The tide went out and did not return.\n');
    await unlink(join(root, bodyPath));
    await symlink(target, join(root, bodyPath));
    await assert.rejects(readStarterRelease(root), /symbolic link/);
  });
});

test('unreadable descriptors and an oversized body are refused', async () => {
  for (const bytes of [Buffer.from([0xff, 0xfe]), Buffer.from('{')]) {
    await withCopy(async (root) => {
      await writeFile(join(root, 'releases.json'), bytes);
      await assert.rejects(readStarterRelease(root), /releases\.json is not/);
    });
  }
  await withCopy(async (root) => {
    await writeFile(
      join(root, bodyPath),
      Buffer.alloc(maximumStarterBodyBytes + 1, 0x61),
    );
    await assert.rejects(readStarterRelease(root), /exceeds byte limit/);
  });
});

async function editInventory(root, edit) {
  const path = join(root, 'releases.json');
  const inventory = JSON.parse(await readFile(path, 'utf8'));
  edit(inventory.entries);
  await writeFile(path, JSON.stringify(inventory));
}

test('a listed entry with no matching item is refused as incomplete', async () => {
  const incomplete = (error) => error.code === 'release-incomplete';
  await withCopy(async (root) => {
    await editInventory(root, (entries) =>
      entries.push({ ...entries[0], version: 2, digest: 'f'.repeat(64) }),
    );
    await assert.rejects(readStarterRelease(root), incomplete);
  });
  await withCopy(async (root) => {
    await editInventory(root, (entries) =>
      entries.push({
        ...entries[0],
        version: 2,
        digest: 'f'.repeat(64),
        listed: false,
      }),
    );
    assert.equal((await readStarterRelease(root)).listTemplates().length, 1);
  });
});

test('a delisted entry of the retired experience kind needs no files', async () => {
  await withCopy(async (root) => {
    await editInventory(root, (entries) =>
      entries.push({
        kind: 'experience',
        key: 'bell',
        version: 1,
        digest: 'a'.repeat(64),
        listed: false,
      }),
    );
    assert.equal((await readStarterRelease(root)).listTemplates().length, 1);
  });
});

test('returned values are frozen and later reads are unchanged', async () => {
  const release = await readStarterRelease(fixture);
  const snapshot = () => JSON.stringify(release.listTemplates());
  const before = snapshot();
  const attempts = [
    () => (release.listTemplates()[0].title = 'x'),
    () => release.listTemplates().push({}),
    () => (release.getTemplate('sample-template').text = 'x'),
  ];
  for (const attempt of attempts) {
    assert.throws(attempt, TypeError);
  }
  assert.equal(snapshot(), before);
});
