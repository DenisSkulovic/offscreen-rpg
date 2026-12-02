import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  readFile,
  symlink,
  writeFile,
  chmod,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LocalObjectStorage, ObjectStorageError } from '../../dist/index.js';

test('local put is exclusive and rejects traversal before disk access', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-object-'));
  t.after(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const storage = new LocalObjectStorage(root);
  const first = Buffer.from('alpha');
  const second = Buffer.from('beta');
  const [a, b] = await Promise.all([
    storage.putIfAbsent(
      'objects/sha256/aa/one.bin',
      first,
      'application/octet-stream',
    ),
    storage.putIfAbsent(
      'objects/sha256/aa/one.bin',
      second,
      'application/octet-stream',
    ),
  ]);
  assert.deepEqual([a, b].sort(), ['already-exists', 'written']);

  const writtenPayload = a === 'written' ? first : b === 'written' ? second : null;
  assert.ok(writtenPayload, 'expected exactly one written result');
  const stored = await storage.get('objects/sha256/aa/one.bin', 16);
  assert.deepEqual(Buffer.from(stored), writtenPayload);
  assert.deepEqual(
    Buffer.from(await storage.get('objects/sha256/aa/one.bin', 16)),
    writtenPayload,
  );
  assert.equal(await storage.exists('objects/sha256/aa/one.bin'), true);
  assert.equal(await storage.exists('objects/sha256/aa/missing.bin'), false);
  await assert.rejects(
    () => storage.putIfAbsent('../secret', first, 'application/octet-stream'),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'invalid-key',
  );
  await assert.rejects(
    () => storage.get('a/../../etc/passwd', 32),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'invalid-key',
  );
  await assert.rejects(
    () => storage.get('objects/sha256/aa/missing.bin', 32),
    (error) => error instanceof ObjectStorageError && error.code === 'missing',
  );
  const big = join(root, 'objects', 'sha256', 'bb', 'big.bin');
  await storage.putIfAbsent(
    'objects/sha256/bb/big.bin',
    Buffer.from('0123456789'),
    'application/octet-stream',
  );
  await assert.rejects(
    () => storage.get('objects/sha256/bb/big.bin', 4),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'too-large',
  );
  assert.equal(await readFile(big, 'utf8'), '0123456789');
});

test('local get returns exact bounds and refuses symlink, directory, and unread oversize', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-object-bounds-'));
  let exactPath = join(root, 'objects', 'exact.bin');
  t.after(async () => {
    try {
      await chmod(exactPath, 0o644);
    } catch {
      // ignore if file missing or root-owned
    }
    await rm(root, { recursive: true, force: true });
  });

  const storage = new LocalObjectStorage(root);
  await storage.putIfAbsent(
    'objects/empty.bin',
    Buffer.alloc(0),
    'application/octet-stream',
  );
  assert.deepEqual(await storage.get('objects/empty.bin', 1), new Uint8Array());
  const exact = Buffer.from('abcd');
  await storage.putIfAbsent(
    'objects/exact.bin',
    exact,
    'application/octet-stream',
  );
  exactPath = join(root, 'objects', 'exact.bin');
  assert.deepEqual(
    Buffer.from(await storage.get('objects/exact.bin', 4)),
    exact,
  );

  const oversized = Buffer.alloc(70 * 1024, 7);
  await storage.putIfAbsent(
    'objects/over.bin',
    oversized,
    'application/octet-stream',
  );
  await assert.rejects(
    () => storage.get('objects/over.bin', 4),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'too-large',
  );

  await writeFile(join(root, 'secret.bin'), Buffer.from('secret-bytes'));
  await symlink(join(root, 'secret.bin'), join(root, 'link.bin'));
  await assert.rejects(
    () => storage.get('link.bin', 64),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'unavailable',
  );

  await mkdir(join(root, 'objects', 'dir.bin'));
  await assert.rejects(
    () => storage.get('objects/dir.bin', 64),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'unavailable',
  );

  if (process.getuid() !== 0) {
    await chmod(join(root, 'objects', 'exact.bin'), 0o000);
    await assert.rejects(
      () => storage.get('objects/exact.bin', 4),
      (error) =>
        error instanceof ObjectStorageError && error.code === 'unavailable',
    );
  }

  const source = await readFile(
    new URL('../../src/local-object-storage.ts', import.meta.url),
    'utf8',
  );
  const getSource = source.slice(
    source.indexOf('async get('),
    source.indexOf('async exists('),
  );
  assert.equal(getSource.includes('readFile'), false);
  assert.match(source, /maxBytes \+ 1 - total/);
  assert.match(source, /readChunkBytes = 64 \* 1024/);
});