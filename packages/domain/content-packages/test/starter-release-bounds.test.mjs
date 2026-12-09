import assert from 'node:assert/strict';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readStarterRelease } from '../dist/index.js';
import { experienceDescriptorSchema } from '../dist/narrative-start/schema.js';
import { validateNarrativeStart } from '../dist/narrative-start/validate.js';

const fixture = join(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'starter',
);
const sample = join(fixture, 'experiences', 'sample-experience');
const maximumReleaseBytes = 32 * 1024 * 1024;
const maximumExperiences = 64;
const bodyBytes = 256 * 1024;

async function withCopy(run) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-starter-bounds-'));
  try {
    await cp(fixture, root, { recursive: true });
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function digestOf(directory) {
  const descriptor = experienceDescriptorSchema.parse(
    JSON.parse(await readFile(join(directory, 'experience.json'), 'utf8')),
  );
  const files = new Map();
  for (const path of [
    descriptor.start,
    ...descriptor.documents.map((document) => document.path),
    descriptor.opening.file,
  ]) {
    files.set(path, await readFile(join(directory, path)));
  }
  return validateNarrativeStart(descriptor, files).digest;
}

/** Adds an experience copied from the sample, with `documents` bodies of the given sizes. */
async function addExperience(root, key, documentSizes = []) {
  const directory = join(root, 'experiences', key);
  await cp(sample, directory, { recursive: true });
  const descriptor = JSON.parse(
    await readFile(join(directory, 'experience.json'), 'utf8'),
  );
  descriptor.key = key;
  if (documentSizes.length > 0) {
    await rm(join(directory, 'documents'), { recursive: true });
    await mkdir(join(directory, 'documents'));
    descriptor.documents = documentSizes.map((_, index) => ({
      path: `documents/d${String(index).padStart(2, '0')}.md`,
      title: `D${index}`,
    }));
    for (const [index, size] of documentSizes.entries()) {
      await writeFile(
        join(directory, descriptor.documents[index].path),
        `${'a'.repeat(size - 1)}\n`,
      );
    }
  }
  await writeFile(
    join(directory, 'experience.json'),
    JSON.stringify(descriptor),
  );
}

/** Records every experience directory in the inventory with its computed digest. */
async function recordExperiences(root) {
  const path = join(root, 'releases.json');
  const inventory = JSON.parse(await readFile(path, 'utf8'));
  const keys = (await readdir(join(root, 'experiences'))).sort();
  inventory.entries = [
    ...inventory.entries.filter((entry) => entry.kind !== 'experience'),
    ...(await Promise.all(
      keys.map(async (key) => ({
        kind: 'experience',
        key,
        version: 1,
        digest: await digestOf(join(root, 'experiences', key)),
        listed: true,
      })),
    )),
  ];
  await writeFile(path, JSON.stringify(inventory));
}

async function treeBytes(path) {
  let total = 0;
  for (const entry of await readdir(path, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isFile()) {
      total += (await stat(join(entry.parentPath, entry.name))).size;
    }
  }
  return total;
}

/** A release whose files total exactly `total` bytes, which is above 3 * 8 MiB. */
async function releaseOfSize(root, total) {
  const full = Array.from({ length: 32 }, () => bodyBytes);
  for (const key of ['big-1', 'big-2', 'big-3', 'big-4']) {
    await addExperience(root, key, full);
  }
  await recordExperiences(root);
  const excess = (await treeBytes(root)) - total;
  const last = full.slice();
  last[31] -= excess;
  await addExperience(root, 'big-4', last);
  await recordExperiences(root);
  assert.equal(await treeBytes(root), total);
}

test('a release of exactly the aggregate byte limit reads; one byte more is refused', async () => {
  await withCopy(async (root) => {
    await releaseOfSize(root, maximumReleaseBytes);
    assert.equal((await readStarterRelease(root)).listExperiences().length, 5);
  });
  await withCopy(async (root) => {
    await releaseOfSize(root, maximumReleaseBytes + 1);
    await assert.rejects(readStarterRelease(root), /exceeds byte limit of/);
  });
});

test('64 experiences read; a 65th directory is refused before any experience is read', async () => {
  await withCopy(async (root) => {
    for (let index = 1; index < maximumExperiences; index += 1) {
      await addExperience(root, `extra-${index}`);
    }
    await recordExperiences(root);
    assert.equal(
      (await readStarterRelease(root)).listExperiences().length,
      maximumExperiences,
    );
    await mkdir(join(root, 'experiences', 'zz-unrecorded'));
    await assert.rejects(readStarterRelease(root), /more than 64 experiences/);
  });
});
