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
import { ObjectStorageError } from '@offscreen/object-storage';
import { LocalObjectStorage } from '@offscreen/object-storage/testing';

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

  const writtenPayload =
    a === 'written' ? first : b === 'written' ? second : null;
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
  const readSource = source.slice(
    source.indexOf('async function readBoundedFile'),
    source.indexOf('function throwIfAborted'),
  );
  assert.match(readSource, /new Uint8Array\(maxBytes\)/);
  assert.match(
    readSource,
    /Buffer\.alloc\(1\)/,
    'one extra byte read detects oversize',
  );
  assert.equal(readSource.includes('allocUnsafe'), false);
  assert.match(source, /readChunkBytes = 64 \* 1024/);
});

test('local get returns an exact-size copy and honours pre-aborted and between-read signals', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-object-signal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const storage = new LocalObjectStorage(root);
  const bytes = Buffer.alloc(200 * 1024, 5);
  await storage.putIfAbsent('o/big.bin', bytes, 'application/octet-stream');
  const exact = await storage.get('o/big.bin', 1024 * 1024);
  assert.equal(exact.byteLength, bytes.length);
  assert.equal(exact.buffer.byteLength, bytes.length);
  assert.deepEqual(Buffer.from(exact), bytes);
  await assert.rejects(
    () => storage.get('o/big.bin', 1024, AbortSignal.abort()),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'unavailable',
  );
  await assert.rejects(
    () =>
      storage.putIfAbsent(
        'o/never.bin',
        bytes,
        'application/octet-stream',
        AbortSignal.abort(),
      ),
    (error) =>
      error instanceof ObjectStorageError && error.code === 'unavailable',
  );
  assert.equal(await storage.exists('o/never.bin'), false);
});
