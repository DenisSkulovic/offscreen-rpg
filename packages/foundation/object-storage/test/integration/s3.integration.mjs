import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
import { createObjectStorage, ObjectStorageError } from '../../dist/index.js';

// The write-once and bounded-read statements against a real S3-compatible server, confirming what
// the unit tests show at the SDK boundary. NOT run by `test` or CI. Requires
// OBJECT_STORAGE_TEST_ENDPOINT, the loopback S3 endpoint of a disposable server that accepts the
// credentials in the environment (a SeaweedFS without identities accepts any). The suite creates
// its own bucket, and empties and deletes it afterwards.

const endpoint = process.env['OBJECT_STORAGE_TEST_ENDPOINT'];
assert.ok(
  endpoint,
  'OBJECT_STORAGE_TEST_ENDPOINT is required for the integration suite',
);
assert.ok(
  ['127.0.0.1', '[::1]', 'localhost'].includes(new URL(endpoint).hostname),
  'integration suite connects to loopback only',
);
process.env['AWS_ACCESS_KEY_ID'] ??= 'obj-test';
process.env['AWS_SECRET_ACCESS_KEY'] ??= 'obj-test';

const region = 'us-east-1';
const bucket = `obj-test-${randomBytes(4).toString('hex')}`;
const admin = new S3Client({ region, endpoint, forcePathStyle: true });
const storage = (options = {}) =>
  createObjectStorage({
    bucket,
    region,
    endpoint,
    forcePathStyle: true,
    ...options,
  });
const code = (c) => (e) => e instanceof ObjectStorageError && e.code === c;
const text = (bytes) => Buffer.from(bytes).toString();

before(async () => {
  await admin.send(new CreateBucketCommand({ Bucket: bucket }));
});

after(async () => {
  const listed = await admin.send(new ListObjectsV2Command({ Bucket: bucket }));
  for (const { Key } of listed.Contents ?? []) {
    await admin.send(new DeleteObjectCommand({ Bucket: bucket, Key }));
  }
  await admin.send(new DeleteBucketCommand({ Bucket: bucket }));
  admin.destroy();
});

test('OBJ-10 OBJ-11 OBJ-16 a written object reads back; a second write leaves it unchanged', async () => {
  const s = storage();
  assert.equal(
    await s.putIfAbsent('once/a', Buffer.from('alpha'), 'text/plain'),
    'written',
  );
  assert.equal(
    await s.putIfAbsent('once/a', Buffer.from('beta'), 'text/plain'),
    'already-exists',
  );
  assert.equal(text(await s.get('once/a', 5)), 'alpha');
});

test('OBJ-12 of eight concurrent writers of one key exactly one writes, and its bytes are stored', async () => {
  const s = storage();
  const payloads = Array.from({ length: 8 }, (unused, index) =>
    Buffer.from(`w${index}`),
  );
  const results = await Promise.all(
    payloads.map((p) => s.putIfAbsent('race/a', p, 'text/plain')),
  );
  assert.equal(results.filter((r) => r === 'written').length, 1);
  assert.equal(results.filter((r) => r === 'already-exists').length, 7);
  assert.equal(
    text(await s.get('race/a', 8)),
    text(payloads[results.indexOf('written')]),
  );
});

test('OBJ-17 OBJ-31 an object longer than the limit is too-large', async () => {
  const s = storage();
  const bytes = randomBytes(1024 * 1024);
  await s.putIfAbsent('large/a', bytes, 'application/octet-stream');
  await assert.rejects(
    () => s.get('large/a', bytes.length - 1),
    code('too-large'),
  );
  assert.deepEqual(Buffer.from(await s.get('large/a', bytes.length)), bytes);
});

test('OBJ-18 a missing key is missing; a missing bucket is unavailable', async () => {
  await assert.rejects(() => storage().get('absent/a', 8), code('missing'));
  await assert.rejects(
    () => storage({ bucket: `${bucket}-absent` }).get('absent/a', 8),
    code('unavailable'),
  );
});

test('OBJ-8 storages with different prefixes on one bucket do not read each other', async () => {
  const a = storage({ prefix: 'tenant-a' });
  const b = storage({ prefix: 'tenant-b' });
  await a.putIfAbsent('k', Buffer.from('a'), 'text/plain');
  await assert.rejects(() => b.get('k', 8), code('missing'));
  assert.equal(
    await b.putIfAbsent('k', Buffer.from('b'), 'text/plain'),
    'written',
  );
  assert.equal(text(await a.get('k', 8)), 'a');
});

test('OBJ-34 a deleted object is missing, and deleting an absent key succeeds', async () => {
  const s = storage();
  await s.putIfAbsent('gone/a', Buffer.from('alpha'), 'text/plain');
  await s.delete('gone/a');
  await s.delete('gone/a');
  await assert.rejects(() => s.get('gone/a', 5), { code: 'missing' });
});
