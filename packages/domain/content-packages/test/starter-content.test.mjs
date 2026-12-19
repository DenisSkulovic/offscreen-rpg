import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readStarterRelease } from '../dist/index.js';

const packageRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(packageRoot, '..', '..', '..', '..');
const starterRoot = join(repoRoot, 'content', 'starter');

const bellDiscriminators = [
  {
    path: 'experiences/bell-beneath-the-tide/START.md',
    bytes: 1346,
    sha256: 'd8b176b73c18bfc17ce55776961097aeb9328603de9df8c843a2b3b7cc446c4d',
  },
  {
    path: 'experiences/bell-beneath-the-tide/documents/larkwater.md',
    bytes: 514,
    sha256: 'e92b5a12f77ebbbf46dcbcfb02f451271032dd3e42ac4d9491c1214140aa95a9',
  },
  {
    path: 'experiences/bell-beneath-the-tide/documents/the-bell-custom.md',
    bytes: 624,
    sha256: '8809e2ed3caf72d0f6900512141ae638106954b2f63e68fe6a77e85c68bad8f8',
  },
  {
    path: 'experiences/bell-beneath-the-tide/documents/caretaker.md',
    bytes: 535,
    sha256: '519cd9d7984107f992a73851d3efa766c884127150d224749b447bc677574739',
  },
  {
    path: 'experiences/bell-beneath-the-tide/opening.md',
    bytes: 788,
    sha256: '521e871a2bcac1b8e95806710a9d1a283b2e0150d758cc1850d9be3ea60bb30b',
  },
];

test('content/starter matches the SCP discriminator table and reads as a release', async () => {
  for (const entry of bellDiscriminators) {
    const filePath = join(starterRoot, entry.path);
    const bytes = await readFile(filePath);
    assert.equal(bytes.byteLength, entry.bytes, entry.path);
    const digest = createHash('sha256').update(bytes).digest('hex');
    assert.equal(digest, entry.sha256, entry.path);
  }

  const release = await readStarterRelease(starterRoot);
  assert.equal(release.listTemplates().length, 5);
  assert.equal(release.listExperiences().length, 1);
  const experience = release.listExperiences()[0];
  assert.equal(experience.key, 'bell-beneath-the-tide');
  assert.equal(experience.version, 2);
  assert.deepEqual(experience.locks, []);
  assert.deepEqual(experience.adjustments, [
    'writer-settings',
    'invention.characters',
    'invention.history',
  ]);
});
