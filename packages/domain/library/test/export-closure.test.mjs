import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const testDir = dirname(fileURLToPath(import.meta.url));
const packageDir = join(testDir, '..');

const FORBIDDEN_PATTERNS = [
  'node:',
  '@offscreen/db',
  '@aws-sdk',
  'drizzle-orm',
  '@smithy',
];

describe('export closure', () => {
  it('package.json exports are exactly contracts, server, persistence', async () => {
    const manifest = JSON.parse(
      await readFile(join(packageDir, 'package.json'), 'utf8'),
    );
    assert.deepEqual(Object.keys(manifest.exports).sort(), [
      './contracts',
      './persistence',
      './server',
    ]);
  });

  it('compiled contracts closure has no forbidden imports', async () => {
    const contractsDir = join(packageDir, 'dist', 'contracts');
    const entries = await readdir(contractsDir);
    const files = ['index.js', ...entries.filter((name) => name.endsWith('.js'))];
    const seen = new Set(files);
    for (const file of [...seen]) {
      const source = await readFile(join(contractsDir, file), 'utf8');
      for (const pattern of FORBIDDEN_PATTERNS) {
        assert.doesNotMatch(
          source,
          new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
          `${file} must not reference ${pattern}`,
        );
      }
    }
  });

  it('dynamic import of package root rejects', async () => {
    await assert.rejects(() => import('@offscreen/library'), /ERR_PACKAGE_PATH_NOT_EXPORTED|Cannot find/);
  });

  it('dynamic import of private package subpaths rejects', async () => {
    await assert.rejects(
      () => import('@offscreen/library/src/server/identity-codec.ts'),
      /ERR_PACKAGE_PATH_NOT_EXPORTED|Cannot find/,
    );
    await assert.rejects(
      () => import('@offscreen/library/dist/server/identity-codec.js'),
      /ERR_PACKAGE_PATH_NOT_EXPORTED|Cannot find/,
    );
  });
});