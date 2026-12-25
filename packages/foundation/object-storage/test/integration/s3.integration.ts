import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { createObjectStorage } from '../../src/index.js';
import type { ObjectStorageConfig } from '../../src/index.js';
import { storageError } from '../fixtures/storage-error.js';
import { must } from '../fixtures/must.js';

// The write-once and bounded-read statements against a real S3-compatible server, confirming what
// the unit tests show at the SDK boundary. Requires
// OBJECT_STORAGE_TEST_ENDPOINT, the loopback S3 endpoint of a disposable server that accepts the
// credentials in the environment (a SeaweedFS without identities accepts any). The suite creates
// its own bucket, and empties and deletes it afterwards.

const endpoint = process.env.OBJECT_STORAGE_TEST_ENDPOINT ?? '';
if (endpoint === '') {
  throw new Error(
    'OBJECT_STORAGE_TEST_ENDPOINT is required for the integration suite',
  );
}
if (!['127.0.0.1', '[::1]', 'localhost'].includes(new URL(endpoint).hostname)) {
  throw new Error('integration suite connects to loopback only');
}
process.env.AWS_ACCESS_KEY_ID ??= 'obj-test';
process.env.AWS_SECRET_ACCESS_KEY ??= 'obj-test';

const region = 'us-east-1';
const bucket = `obj-test-${randomBytes(4).toString('hex')}`;
const admin = new S3Client({ region, endpoint, forcePathStyle: true });

function storageOf(options: Partial<ObjectStorageConfig> = {}) {
  return createObjectStorage({
    bucket,
    region,
    endpoint,
    forcePathStyle: true,
    ...options,
  });
}

function text(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString();
}

beforeAll(async () => {
  await admin.send(new CreateBucketCommand({ Bucket: bucket }));
});

afterAll(async () => {
  const listed = await admin.send(new ListObjectsV2Command({ Bucket: bucket }));
  for (const { Key } of listed.Contents ?? []) {
    await admin.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
  }
  await admin.send(new DeleteBucketCommand({ Bucket: bucket }));
  admin.destroy();
});

test('OBJ-10 OBJ-11 OBJ-16 a written object reads back; a second write leaves it unchanged', async () => {
  const s = storageOf();
  await expect(
    s.putIfAbsent('once/a', Buffer.from('alpha'), 'text/plain'),
  ).resolves.toBe('written');
  await expect(
    s.putIfAbsent('once/a', Buffer.from('beta'), 'text/plain'),
  ).resolves.toBe('already-exists');
  expect(text(await s.get('once/a', 5))).toBe('alpha');
});

test('OBJ-12 of eight concurrent writers of one key exactly one writes, and its bytes are stored', async () => {
  const s = storageOf();
  const payloads = Array.from({ length: 8 }, (_, index) =>
    Buffer.from(`w${String(index)}`),
  );
  const results = await Promise.all(
    payloads.map((p) => s.putIfAbsent('race/a', p, 'text/plain')),
  );
  expect(results.filter((r) => r === 'written')).toHaveLength(1);
  expect(results.filter((r) => r === 'already-exists')).toHaveLength(7);
  expect(text(await s.get('race/a', 8))).toBe(
    text(must(payloads[results.indexOf('written')])),
  );
});

test('OBJ-17 OBJ-31 an object longer than the limit is too-large', async () => {
  const s = storageOf();
  const bytes = randomBytes(1024 * 1024);
  await s.putIfAbsent('large/a', bytes, 'application/octet-stream');
  await expect(s.get('large/a', bytes.length - 1)).rejects.toMatchObject(
    storageError('too-large'),
  );
  expect(Buffer.from(await s.get('large/a', bytes.length))).toStrictEqual(
    bytes,
  );
});

test('OBJ-18 OBJ-39 a missing key is missing; a missing bucket is unavailable', async () => {
  await expect(storageOf().get('absent/a', 8)).rejects.toMatchObject(
    storageError('missing'),
  );
  await expect(
    storageOf({ bucket: `${bucket}-absent` }).get('absent/a', 8),
  ).rejects.toMatchObject(storageError('unavailable'));
});

test('OBJ-34 OBJ-40 a deleted object is missing, and deleting an absent key succeeds', async () => {
  const s = storageOf();
  await s.putIfAbsent('gone/a', Buffer.from('alpha'), 'text/plain');
  await s.delete('gone/a');
  await s.delete('gone/a');
  await expect(s.get('gone/a', 5)).rejects.toMatchObject(
    storageError('missing'),
  );
});
