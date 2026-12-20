import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import * as root from '../../dist/index.js';
import { S3ObjectStorage } from '../../dist/s3-object-storage.js';

// Specification tests of the storage that createObjectStorage builds, through its internal
// adapter with the SDK client replaced at its `send` boundary: real command objects and an
// in-memory store that answers as S3 does. The store's own atomicity is proven against a real
// S3-compatible server in test/integration, not here.

const { ObjectStorageError } = root;
const code = (c) => (e) => e instanceof ObjectStorageError && e.code === c;
const failure = (name, status) =>
  Object.assign(new Error(name), {
    name,
    $metadata: { httpStatusCode: status },
  });

/** In-memory conditional-create store behind the SDK `send` boundary. */
function memory() {
  const objects = new Map();
  const commands = [];
  return {
    objects,
    commands,
    client: {
      async send(command) {
        commands.push(command);
        const { Key: key } = command.input;
        if (command instanceof PutObjectCommand) {
          if (command.input.IfNoneMatch !== '*') {
            throw new Error('unconditional put');
          }
          if (objects.has(key)) {
            throw failure('PreconditionFailed', 412);
          }
          objects.set(key, {
            body: Buffer.from(command.input.Body),
            contentType: command.input.ContentType,
          });
          return {};
        }
        if (command instanceof GetObjectCommand) {
          if (!objects.has(key)) {
            throw failure('NoSuchKey', 404);
          }
          const { body } = objects.get(key);
          return {
            Body: Readable.from([body.subarray(0, 2), body.subarray(2)]),
            ContentLength: body.length,
          };
        }
        if (command instanceof DeleteObjectCommand) {
          objects.delete(key);
          return {};
        }
        throw new Error(`unexpected ${command.constructor.name}`);
      },
    },
  };
}

const throwing = (thrown) =>
  new S3ObjectStorage({
    client: {
      send: async () => {
        throw thrown;
      },
    },
    bucket: 'bucket',
  });

test('OBJ-1 OBJ-3 the root exports the setting functions, the error and the ceiling', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'ObjectStorageError',
    'createObjectStorage',
    'maximumObjectBytes',
    'readObjectStorageConfig',
  ]);
});

test('OBJ-6 OBJ-7 createObjectStorage refuses an invalid bucket name or prefix', () => {
  const create = (overrides) =>
    root.createObjectStorage({
      bucket: 'bucket',
      region: 'us-east-1',
      forcePathStyle: false,
      ...overrides,
    });
  for (const bucket of [
    '',
    ' bucket ',
    'ab',
    'a'.repeat(64),
    'Bucket',
    'my_bucket',
    '-bucket',
    'bucket-',
    'my/bucket',
  ]) {
    assert.throws(() => create({ bucket }), TypeError, bucket);
  }
  for (const prefix of ['tenant/', ' tenant', '///', 'a//b', 'a b', '']) {
    assert.throws(() => create({ prefix }), TypeError, JSON.stringify(prefix));
  }
  for (const valid of [
    { bucket: 'abc' },
    { bucket: 'a'.repeat(63) },
    { bucket: 'my.bucket-1', prefix: 'a/b' },
  ]) {
    create(valid).destroy();
  }
});

test('OBJ-8 a prefix is joined to the key; without one the key is stored as given', async () => {
  const m = memory();
  const plain = new S3ObjectStorage({ client: m.client, bucket: 'bucket' });
  const tenant = new S3ObjectStorage({
    client: m.client,
    bucket: 'bucket',
    prefix: 'tenant/a',
  });
  const other = new S3ObjectStorage({
    client: m.client,
    bucket: 'bucket',
    prefix: 'tenant/b',
  });
  await plain.putIfAbsent('k/1', Buffer.from('plain'), 'text/plain');
  await tenant.putIfAbsent('k/1', Buffer.from('a'), 'text/plain');
  assert.deepEqual([...m.objects.keys()], ['k/1', 'tenant/a/k/1']);
  assert.equal(Buffer.from(await tenant.get('k/1', 8)).toString(), 'a');
  await assert.rejects(() => other.get('k/1', 8), code('missing'));
});

test('OBJ-9 an invalid key or a stored key over 1024 bytes fails with invalid-key and sends nothing', async () => {
  let sent = 0;
  const send = async () => void (sent += 1);
  const s = new S3ObjectStorage({ client: { send }, bucket: 'bucket' });
  for (const key of [
    '',
    '/a',
    'a/',
    'a//b',
    'a/./b',
    'a/../b',
    '..',
    'a\\b',
    'é',
    'a b',
    'a'.repeat(1025),
  ]) {
    await assert.rejects(() => s.get(key, 8), code('invalid-key'), key);
    await assert.rejects(
      () => s.putIfAbsent(key, new Uint8Array(1), 'text/plain'),
      code('invalid-key'),
      key,
    );
  }
  const prefixed = new S3ObjectStorage({
    client: { send },
    bucket: 'bucket',
    prefix: 'p',
  });
  const longest = 'a'.repeat(1024 - 2);
  await assert.rejects(
    () => prefixed.putIfAbsent(longest + 'a', new Uint8Array(1), 'text/plain'),
    code('invalid-key'),
  );
  await assert.rejects(
    () => prefixed.get(longest + 'a', 8),
    code('invalid-key'),
  );
  assert.equal(sent, 0);
  await prefixed.putIfAbsent(longest, new Uint8Array(1), 'text/plain');
  assert.equal(sent, 1);
});

test('OBJ-7 OBJ-9 a segment with a character outside the S3 safe set is an invalid key', async () => {
  let sent = 0;
  const s = new S3ObjectStorage({
    client: { send: async () => void (sent += 1) },
    bucket: 'bucket',
  });
  for (const key of ['a?b', 'a#b', 'a%20b', 'a+b', 'a&b', 'a{b}', 'a~b']) {
    await assert.rejects(() => s.get(key, 8), code('invalid-key'), key);
  }
  assert.equal(sent, 0);
  await s.get("A-z_0.9!*'()/x", 8).catch(() => undefined);
  assert.equal(sent, 1);
});

test('OBJ-10 OBJ-11 a first put stores the bytes and content type; a second leaves them unchanged', async () => {
  const m = memory();
  const s = new S3ObjectStorage({ client: m.client, bucket: 'bucket' });
  assert.equal(
    await s.putIfAbsent(
      'objects/a.bin',
      Buffer.from('wxyz'),
      'application/octet-stream',
    ),
    'written',
  );
  assert.equal(
    await s.putIfAbsent('objects/a.bin', Buffer.from('nope'), 'text/plain'),
    'already-exists',
  );
  assert.deepEqual(m.objects.get('objects/a.bin'), {
    body: Buffer.from('wxyz'),
    contentType: 'application/octet-stream',
  });
  assert.equal(Buffer.from(await s.get('objects/a.bin', 4)).toString(), 'wxyz');
});

test('OBJ-13 a refused, failed or unacknowledged put is unavailable, and reading the key settles it', async () => {
  for (const thrown of [
    failure('Conflict', 409),
    failure('AccessDenied', 403),
    failure('InternalError', 500),
    failure('SlowDown', 503),
    'boom',
    null,
  ]) {
    await assert.rejects(
      () => throwing(thrown).putIfAbsent('a', new Uint8Array(1), 'text/plain'),
      code('unavailable'),
    );
  }
  // The store commits and the acknowledgement is lost: unavailable now; reading the key settles it.
  const m = memory();
  let lose = true;
  const s = new S3ObjectStorage({
    bucket: 'bucket',
    client: {
      send: async (command, options) => {
        const answer = await m.client.send(command, options);
        if (lose && command instanceof PutObjectCommand) {
          lose = false;
          throw new Error('connection reset');
        }
        return answer;
      },
    },
  });
  await assert.rejects(
    () => s.putIfAbsent('a', Buffer.from('v'), 'text/plain'),
    code('unavailable'),
  );
  assert.equal(Buffer.from(await s.get('a', 4)).toString(), 'v');
});

test('OBJ-14 OBJ-15 OBJ-30 oversize bytes, non-bytes and an empty content type are refused before sending', async () => {
  let sent = 0;
  const s = new S3ObjectStorage({
    client: { send: async () => void (sent += 1) },
    bucket: 'bucket',
  });
  assert.equal(root.maximumObjectBytes, 32 * 1024 * 1024);
  await assert.rejects(
    () =>
      s.putIfAbsent(
        'a',
        new Uint8Array(root.maximumObjectBytes + 1),
        'text/plain',
      ),
    code('too-large'),
  );
  await assert.rejects(
    () => s.putIfAbsent('a', 'text', 'text/plain'),
    TypeError,
  );
  await assert.rejects(
    () => s.putIfAbsent('a', new Uint8Array(1), ''),
    TypeError,
  );
  assert.equal(sent, 0);
  await s.putIfAbsent(
    'a',
    new Uint8Array(root.maximumObjectBytes),
    'text/plain',
  );
  assert.equal(sent, 1);
});

test('OBJ-18 only NoSuchKey answered with 404 is missing; every other failure is unavailable', async () => {
  const outcome = (thrown) =>
    throwing(thrown)
      .get('a', 8)
      .then(
        () => 'ok',
        (e) => e.code,
      );
  assert.equal(await outcome(failure('NoSuchKey', 404)), 'missing');
  for (const thrown of [
    failure('NoSuchBucket', 404),
    failure('NotFound', 404),
    failure('NoSuchKey', 403),
    failure('AccessDenied', 403),
    failure('InternalError', 500),
    failure('NoSuchKey', undefined),
    'NoSuchKey',
    null,
    undefined,
    {
      name: 'NoSuchKey',
      get $metadata() {
        throw new Error('hostile');
      },
    },
  ]) {
    assert.equal(await outcome(thrown), 'unavailable');
  }
});

test('OBJ-25 a failure carries its code as message and the underlying error as cause', async () => {
  const underlying = failure('InternalError', 500);
  const error = await throwing(underlying)
    .get('a', 8)
    .catch((e) => e);
  assert.ok(error instanceof ObjectStorageError);
  assert.equal(error.code, 'unavailable');
  assert.equal(error.message, 'unavailable');
  assert.equal(error.cause, underlying);
  const oversize = await new S3ObjectStorage({
    client: memory().client,
    bucket: 'bucket',
  })
    .putIfAbsent(
      'a',
      new Uint8Array(root.maximumObjectBytes + 1).fill(7),
      'text/plain',
    )
    .catch((e) => e);
  assert.equal(oversize.message, 'too-large');
  assert.equal(oversize.cause, undefined);
});

test('OBJ-28 only object creation, read and delete requests are sent', async () => {
  const m = memory();
  const s = new S3ObjectStorage({ client: m.client, bucket: 'bucket' });
  await s.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await s.putIfAbsent('a', Buffer.from('2'), 'text/plain');
  await s.get('a', 4);
  await s.get('b', 4).catch(() => undefined);
  await s.delete('a');
  assert.deepEqual(
    m.commands.map((c) => [c.constructor.name, c.input.IfNoneMatch]),
    [
      ['PutObjectCommand', '*'],
      ['PutObjectCommand', '*'],
      ['GetObjectCommand', undefined],
      ['GetObjectCommand', undefined],
      ['DeleteObjectCommand', undefined],
    ],
  );
});

test('OBJ-34 delete removes the object once, and a key with no object also succeeds', async () => {
  const m = memory();
  const s = new S3ObjectStorage({
    client: m.client,
    bucket: 'bucket',
    prefix: 'p',
  });
  await s.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await s.delete('a');
  await s.delete('a');
  await assert.rejects(() => s.get('a', 4), code('missing'));
  const sent = m.commands.filter((c) => c instanceof DeleteObjectCommand);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].input, { Bucket: 'bucket', Key: 'p/a' });
});

test('OBJ-34 a failed or aborted delete is unavailable after one attempt; an invalid key sends nothing', async () => {
  const sends = [];
  const s = new S3ObjectStorage({
    bucket: 'bucket',
    client: {
      send: async (command) => {
        sends.push(command);
        throw failure('InternalError', 500);
      },
    },
  });
  await assert.rejects(() => s.delete('a'), code('unavailable'));
  assert.equal(sends.length, 1);
  await assert.rejects(() => s.delete('../a'), code('invalid-key'));
  await assert.rejects(
    () => s.delete('a', AbortSignal.abort()),
    code('unavailable'),
  );
  assert.equal(sends.length, 1);
  const controller = new AbortController();
  const late = new S3ObjectStorage({
    bucket: 'bucket',
    client: {
      send: async () => {
        controller.abort();
        return {};
      },
    },
  });
  await assert.rejects(
    () => late.delete('a', controller.signal),
    code('unavailable'),
  );
});

test('OBJ-13 a put aborted after its request was sent is unavailable even when the store acknowledges it', async () => {
  const controller = new AbortController();
  const s = new S3ObjectStorage({
    bucket: 'bucket',
    client: {
      send: async () => {
        controller.abort();
        return {};
      },
    },
  });
  await assert.rejects(
    () =>
      s.putIfAbsent('a', new Uint8Array(1), 'text/plain', controller.signal),
    code('unavailable'),
  );
});
