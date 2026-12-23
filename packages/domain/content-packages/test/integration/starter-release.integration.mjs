import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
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
  const release = mkdtempSync(join(tmpdir(), 'starter-'));
  t.after(() => rmSync(release, { recursive: true, force: true }));
  cpSync(fixture, release, { recursive: true });
  writeFileSync(
    join(release, 'templates/sample-template.md'),
    Buffer.alloc(maximumStarterBodyBytes + 1, 0x61),
  );
  await assert.rejects(readStarterRelease(release), /exceeds byte limit/);
});
