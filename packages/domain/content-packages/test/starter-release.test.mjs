import assert from 'node:assert/strict';
import {
  cp,
  mkdtemp,
  readFile,
  rename,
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
const bodyPath = 'experiences/sample-experience/opening.md';

async function withCopy(run) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-starter-release-'));
  try {
    await cp(fixture, root, { recursive: true });
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function pins() {
  const release = await readStarterRelease(fixture);
  const [template] = release.listTemplates();
  const [experience] = release.listExperiences();
  return {
    release,
    template: {
      key: template.key,
      version: template.version,
      digest: template.digest,
    },
    experience: {
      key: experience.key,
      version: experience.version,
      digest: experience.digest,
    },
  };
}

test('the fixture release reads, lists and resolves exact pins', async () => {
  const { release, template, experience } = await pins();
  assert.equal(Object.isFrozen(release), true);
  assert.equal(release.listTemplates().length, 1);
  assert.equal(release.listExperiences().length, 1);
  assert.equal('text' in release.listTemplates()[0], false);
  assert.equal(release.getTemplate('sample-template').text.length > 0, true);
  assert.equal(release.getTemplate('missing'), undefined);
  const t = release.resolveTemplate(template);
  assert.equal(t.status, 'ok');
  assert.equal(t.value.digest, template.digest);
  const e = release.resolveExperience(experience);
  assert.equal(e.status, 'ok');
  assert.equal(e.value.opening.offeredIntentions.length, 1);
});

test('a wrong digest, older version or unknown key resolves stale', async () => {
  const { release, template, experience } = await pins();
  assert.deepEqual(
    release.resolveTemplate({ ...template, digest: 'f'.repeat(64) }),
    { status: 'stale' },
  );
  assert.deepEqual(
    release.resolveExperience({ ...experience, digest: 'f'.repeat(64) }),
    { status: 'stale' },
  );
  assert.deepEqual(release.resolveExperience({ ...experience, version: 0 }), {
    status: 'stale',
  });
  assert.deepEqual(release.resolveTemplate({ ...template, key: 'nope' }), {
    status: 'stale',
  });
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

test('a delisted entry is hidden and its pin resolves stale', async () => {
  const { template, experience } = await pins();
  await withCopy(async (root) => {
    const path = join(root, 'releases.json');
    const inventory = JSON.parse(await readFile(path, 'utf8'));
    for (const entry of inventory.entries) entry.listed = false;
    await writeFile(path, JSON.stringify(inventory));
    const release = await readStarterRelease(root);
    assert.equal(release.listTemplates().length, 0);
    assert.equal(release.listExperiences().length, 0);
    assert.equal(release.getTemplate('sample-template'), undefined);
    assert.deepEqual(release.resolveTemplate(template), { status: 'stale' });
    assert.deepEqual(release.resolveExperience(experience), {
      status: 'stale',
    });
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
    await rm(join(root, 'experiences', 'sample-experience'), {
      recursive: true,
    });
    await assert.rejects(readStarterRelease(root), incomplete);
  });
  await withCopy(async (root) => {
    await editInventory(root, (entries) =>
      entries.push({ ...entries[1], version: 2, digest: 'f'.repeat(64) }),
    );
    await assert.rejects(readStarterRelease(root), incomplete);
  });
  await withCopy(async (root) => {
    await editInventory(root, (entries) =>
      entries.push({
        ...entries[1],
        version: 2,
        digest: 'f'.repeat(64),
        listed: false,
      }),
    );
    assert.equal((await readStarterRelease(root)).listExperiences().length, 1);
  });
});

test('a missing or symlinked experiences directory is refused by name', async () => {
  await withCopy(async (root) => {
    await editInventory(root, (entries) => (entries[1].listed = false));
    await rm(join(root, 'experiences'), { recursive: true });
    await assert.rejects(
      readStarterRelease(root),
      /has no experiences directory/,
    );
  });
  await withCopy(async (root) => {
    await rename(join(root, 'experiences'), join(root, 'elsewhere'));
    await symlink(join(root, 'elsewhere'), join(root, 'experiences'));
    await assert.rejects(readStarterRelease(root), /must be a real directory/);
  });
});

test('returned values are frozen and later reads are unchanged', async () => {
  const { release, template, experience } = await pins();
  const before = JSON.stringify([
    release.listTemplates(),
    release.listExperiences(),
    release.resolveTemplate(template),
    release.resolveExperience(experience),
  ]);
  const held = release.resolveExperience(experience).value;
  const attempts = [
    () => (release.listTemplates()[0].title = 'x'),
    () => release.listExperiences().push({}),
    () => (release.getTemplate('sample-template').text = 'x'),
    () => (held.documents[0].text = 'x'),
    () => held.documents.pop(),
    () => (held.opening.offeredIntentions[0].label = 'x'),
    () => (held.inventionMaximum.places = 'broad'),
    () => held.locks.push('invention.places'),
    () => (held.recommendedProfile.digest = 'f'.repeat(64)),
  ];
  for (const attempt of attempts) {
    assert.throws(attempt, TypeError);
  }
  assert.equal(
    JSON.stringify([
      release.listTemplates(),
      release.listExperiences(),
      release.resolveTemplate(template),
      release.resolveExperience(experience),
    ]),
    before,
  );
});
