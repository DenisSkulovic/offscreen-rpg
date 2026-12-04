import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { ObjectStorageError, S3ObjectStorage } from '../../dist/index.js';

// Offline scoped proof (PROOF D): an in-memory map behind the SDK boundary models identity, absence and denial.
// It is not provider atomicity; the native conditional race belongs to the later native proof.

const failure = (name, status) =>
  Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode: status },
  });

function scopedClient(identity, objects, log) {
  return {
    async send(command) {
      log.push(command);
      const key = command.input.Key;
      if (command instanceof PutObjectCommand) {
        assert.equal(command.input.IfNoneMatch, '*');
        if (objects.has(key)) throw failure('PreconditionFailed', 412);
        objects.set(key, {
          owner: identity,
          body: Buffer.from(command.input.Body),
        });
        return {};
      }
      if (command instanceof GetObjectCommand) {
        const entry = objects.get(key);
        if (!entry) throw failure('NoSuchKey', 404);
        if (entry.owner !== identity) throw failure('Forbidden', 403);
        return {
          Body: Readable.from([entry.body]),
          ContentLength: entry.body.length,
        };
      }
      throw new Error(`unexpected ${command.constructor.name}`);
    },
  };
}

const text = (bytes) => Buffer.from(bytes).toString();
const rejectsWith = (promise, code) =>
  assert.rejects(
    promise,
    (e) => e instanceof ObjectStorageError && e.code === code,
  );

test('scoped access: duplicate, missing, denied and cross-identity reads', async () => {
  const objects = new Map();
  const log = [];
  const owner = new S3ObjectStorage({
    bucket: 'own',
    client: scopedClient('own', objects, log),
  });
  const stranger = new S3ObjectStorage({
    bucket: 'other',
    client: scopedClient('other', objects, log),
  });
  const denied = new S3ObjectStorage({
    bucket: 'denied',
    client: {
      send: async () => {
        throw failure('Forbidden', 403);
      },
    },
  });

  assert.equal(
    await owner.putIfAbsent('p/object.bin', Buffer.from('alpha'), 'text/plain'),
    'written',
  );
  assert.equal(
    await owner.putIfAbsent('p/object.bin', Buffer.from('beta'), 'text/plain'),
    'already-exists',
  );
  assert.equal(
    text(await owner.get('p/object.bin', 16)),
    'alpha',
    'duplicate with different bytes leaves the original',
  );
  await rejectsWith(owner.get('p/missing.bin', 16), 'missing');
  await rejectsWith(stranger.get('p/object.bin', 16), 'unavailable');
  assert.equal(
    await stranger.putIfAbsent(
      'p/stranger.bin',
      Buffer.from('other'),
      'text/plain',
    ),
    'written',
  );
  await rejectsWith(owner.get('p/stranger.bin', 16), 'unavailable');
  await rejectsWith(denied.get('p/object.bin', 16), 'unavailable');
  await rejectsWith(
    denied.putIfAbsent('p/object.bin', Buffer.from('x'), 'text/plain'),
    'unavailable',
  );
  assert.ok(
    log.every((c) => c.input.Bucket === 'own' || c.input.Bucket === 'other'),
  );
});

test('eight concurrent creators of one stable key yield one written, seven already-exists, and the written payload persists', async () => {
  const objects = new Map();
  const owner = new S3ObjectStorage({
    bucket: 'own',
    client: scopedClient('own', objects, []),
  });
  const payloads = Array.from({ length: 8 }, (_, i) => Buffer.from(`w${i}`));
  const results = await Promise.all(
    payloads.map((p) => owner.putIfAbsent('p/race.bin', p, 'text/plain')),
  );
  assert.equal(results.filter((r) => r === 'written').length, 1);
  assert.equal(results.filter((r) => r === 'already-exists').length, 7);
  const winner = results.indexOf('written');
  assert.equal(
    text(await owner.get('p/race.bin', 8)),
    text(payloads[winner]),
    'persisted bytes belong to the acknowledged writer',
  );
});
