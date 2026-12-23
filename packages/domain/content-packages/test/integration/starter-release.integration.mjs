import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import { createContentPackageServices } from '../../dist/index.js';

const { starterReleases } = createContentPackageServices();
const readStarterRelease = (dir) => starterReleases.read(dir);

const maximumStarterBodyBytes = 256 * 1024;

const here = dirname(fileURLToPath(import.meta.url));
const fixture = join(here, '..', 'fixtures', 'starter');
const starterRoot = join(
  here,
  '..',
  '..',
  '..',
  '..',
  '..',
  'content',
  'starter',
);

test('CPK-3 CPK-4 the fixture release reads from its files and lists', async () => {
  const release = await readStarterRelease(fixture);
  assert.equal(release.listTemplates().length, 1);
  assert.equal('text' in release.listTemplates()[0], false);
  assert.equal(release.getTemplate('sample-template').text.length > 0, true);
});

test('content/starter reads as a release of five templates', async () => {
  const release = await readStarterRelease(starterRoot);
  assert.equal(release.listTemplates().length, 5);
});

test('CPK-17 an oversized body is refused', async (t) => {
  editFiles(t, fixture, {
    'templates/sample-template.md': Buffer.alloc(
      maximumStarterBodyBytes + 1,
      0x61,
    ),
  });
  await assert.rejects(readStarterRelease(fixture), /exceeds byte limit/);
});
