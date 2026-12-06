import assert from 'node:assert/strict';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LocalObjectStorage } from '../../dist/testing.js';

test('sweepOlderThan deletes only aged files under the prefix', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sweep-'));
  try {
    const storage = new LocalObjectStorage(root);
    const bytes = new Uint8Array([1]);
    for (const key of ['t/ns/old', 't/ns/new', 'other/old']) {
      await storage.putIfAbsent(key, bytes, 'application/octet-stream');
    }
    const aged = new Date(Date.now() - 20 * 86_400_000);
    await utimes(join(root, 't/ns/old'), aged, aged);
    await utimes(join(root, 'other/old'), aged, aged);
    assert.equal(await storage.sweepOlderThan('t/ns', 10 * 86_400_000), 1);
    assert.equal(await storage.exists('t/ns/old'), false);
    assert.equal(await storage.exists('t/ns/new'), true);
    assert.equal(await storage.exists('other/old'), true);
    assert.equal(await storage.sweepOlderThan('t/absent', 1), 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
