import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';
import { createContentPackageServices } from '../../src/index.js';

const { starterReleases } = createContentPackageServices();
const readStarterRelease = (dir: string) => starterReleases.read(dir);

const here = dirname(fileURLToPath(import.meta.url));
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

test('content/starter reads as a release of five templates', async () => {
  const release = await readStarterRelease(starterRoot);
  assert.equal(release.listTemplates().length, 5);
});
