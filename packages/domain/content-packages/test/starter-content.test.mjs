import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createContentPackageServices } from '../dist/index.js';

const { starterReleases } = createContentPackageServices();
const readStarterRelease = (dir) => starterReleases.read(dir);

const packageRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(packageRoot, '..', '..', '..', '..');
const starterRoot = join(repoRoot, 'content', 'starter');

test('content/starter reads as a release of five templates', async () => {
  const release = await readStarterRelease(starterRoot);
  assert.equal(release.listTemplates().length, 5);
});
