import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import * as root from '../../dist/index.js';

const { S3ObjectStorage, ObjectStorageError } = root;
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
          if (command.input.IfNoneMatch !== '*')
            throw new Error('unconditional put');
          if (objects.has(key)) throw failure('PreconditionFailed', 412);
          objects.set(key, Buffer.from(command.input.Body));
          return {};
        }
        if (command instanceof GetObjectCommand) {
          if (!objects.has(key)) throw failure('NoSuchKey', 404);
          const bytes = objects.get(key);
          return {
            Body: Readable.from([bytes.subarray(0, 2), bytes.subarray(2)]),
            ContentLength: bytes.length,
          };
        }
        throw new Error(`unexpected ${command.constructor.name}`);
      },
    },
  };
}

test('root exports exactly the curated public surface', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'ObjectStorageError',
    'S3ObjectStorage',
    'maximumObjectBytes',
  ]);
  assert.equal(root.maximumObjectBytes, 32 * 1024 * 1024);
});

test('constructor requires a caller client and valid bucket and prefix, and never uses ambient config', () => {
  const client = { send: async () => ({}) };
  for (const config of [
    undefined,
    {},
    { bucket: 'b' },
    { client: {}, bucket: 'b' },
    { client, bucket: ' ' },
    { client },
    { client, bucket: 'b', prefix: '///' },
    { client, bucket: 'b', prefix: 'a//b' },
    { client, bucket: 'b', prefix: 3 },
  ]) {
    assert.throws(() => new S3ObjectStorage(config), TypeError);
  }
  new S3ObjectStorage({ client, bucket: ' b ', prefix: '  ' });
});

test('conditional put: stable composed key, exact command, duplicate is already-exists, bytes never overwritten', async () => {
  const m = memory();
  const s = new S3ObjectStorage({
    client: m.client,
    bucket: ' lab ',
    prefix: 'tenant/',
  });
  const bytes = Buffer.from('wxyz');
  assert.equal(
    await s.putIfAbsent('objects/a.bin', bytes, 'application/octet-stream'),
    'written',
  );
  assert.equal(
    await s.putIfAbsent('objects/a.bin', Buffer.from('nope'), 'text/plain'),
    'already-exists',
  );
  assert.equal(m.objects.get('tenant/objects/a.bin').toString(), 'wxyz');
  const put = m.commands[0];
  assert.ok(put instanceof PutObjectCommand);
  assert.deepEqual(
    { ...put.input },
    {
      Bucket: 'lab',
      Key: 'tenant/objects/a.bin',
      Body: bytes,
      ContentType: 'application/octet-stream',
      IfNoneMatch: '*',
    },
  );
  assert.equal(Buffer.from(await s.get('objects/a.bin', 4)).toString(), 'wxyz');
  assert.ok(
    m.commands.every(
      (c) => c instanceof PutObjectCommand || c instanceof GetObjectCommand,
    ),
    'only Get and Put are ever sent',
  );
});

test('unprefixed keys are used as given and the full stored key is capped at 1024 bytes', async () => {
  const m = memory();
  const plain = new S3ObjectStorage({ client: m.client, bucket: 'b' });
  await plain.putIfAbsent('k/1', new Uint8Array(1), 'text/plain');
  assert.ok(m.objects.has('k/1'));
  const prefixed = new S3ObjectStorage({
    client: m.client,
    bucket: 'b',
    prefix: 'p',
  });
  const sent = m.commands.length;
  const fits = 'a'.repeat(1024 - 2);
  assert.equal(
    await prefixed.putIfAbsent(fits, new Uint8Array(1), 'text/plain'),
    'written',
  );
  await assert.rejects(
    () => prefixed.putIfAbsent(fits + 'a', new Uint8Array(1), 'text/plain'),
    code('invalid-key'),
  );
  await assert.rejects(() => prefixed.get(fits + 'a', 8), code('invalid-key'));
  assert.equal(m.commands.length, sent + 1);
});

test('invalid keys, oversize bytes and malformed inputs are refused before any send', async () => {
  let sent = 0;
  const s = new S3ObjectStorage({
    client: { send: async () => void (sent += 1) },
    bucket: 'b',
  });
  for (const key of [
    '',
    '/a',
    'a//b',
    'a/./b',
    'a/../b',
    'a\\b',
    'é',
    'a'.repeat(1025),
  ]) {
    await assert.rejects(() => s.get(key, 8), code('invalid-key'), key);
    await assert.rejects(
      () => s.putIfAbsent(key, new Uint8Array(1), 'text/plain'),
      code('invalid-key'),
      key,
    );
  }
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
    () => s.putIfAbsent('a', new Uint8Array(1), ' '),
    TypeError,
  );
  assert.equal(sent, 0);
});

test('put outcomes: 409, 403, 5xx and thrown primitives are unavailable; a lost acknowledgement is not proof of non-commit', async () => {
  for (const thrown of [
    failure('Conflict', 409),
    failure('Forbidden', 403),
    failure('InternalError', 500),
    'boom',
    null,
  ]) {
    const s = new S3ObjectStorage({
      client: {
        send: async () => {
          throw thrown;
        },
      },
      bucket: 'b',
    });
    await assert.rejects(
      () => s.putIfAbsent('a', new Uint8Array(1), 'text/plain'),
      code('unavailable'),
    );
  }
  // Commit happens, acknowledgement is lost: unavailable now, the stable key then reports already-exists with the real bytes.
  const m = memory();
  let lose = true;
  const s = new S3ObjectStorage({
    bucket: 'b',
    client: {
      send: async (c, o) => {
        const r = await m.client.send(c, o);
        if (lose && c instanceof PutObjectCommand) {
          lose = false;
          throw new Error('connection reset');
        }
        return r;
      },
    },
  });
  await assert.rejects(
    () => s.putIfAbsent('a', Buffer.from('v'), 'text/plain'),
    code('unavailable'),
  );
  assert.equal(
    await s.putIfAbsent('a', Buffer.from('v'), 'text/plain'),
    'already-exists',
  );
  assert.equal(Buffer.from(await s.get('a', 4)).toString(), 'v');
});

test('get outcomes: only explicit NoSuchKey with 404 is missing', async () => {
  const outcome = async (thrown) => {
    const s = new S3ObjectStorage({
      client: {
        send: async () => {
          throw thrown;
        },
      },
      bucket: 'b',
    });
    return s.get('a', 8).then(
      () => 'ok',
      (e) => e.code,
    );
  };
  assert.equal(await outcome(failure('NoSuchKey', 404)), 'missing');
  for (const thrown of [
    failure('NoSuchBucket', 404),
    failure('NotFound', 404),
    failure('NoSuchKey', 403),
    failure('Forbidden', 403),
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
  assert.equal(
    await new S3ObjectStorage({
      client: { send: async () => ({ Body: undefined }) },
      bucket: 'b',
    })
      .get('a', 8)
      .then(
        () => 'ok',
        (e) => e.code,
      ),
    'unavailable',
  );
});

test('put aborted before dispatch or while pending is unavailable and honours the combined signal', async () => {
  const controller = new AbortController();
  let seen;
  const s = new S3ObjectStorage({
    client: {
      send: async (_c, o) => {
        seen = o.abortSignal;
        controller.abort();
        return {};
      },
    },
    bucket: 'b',
  });
  await assert.rejects(
    () =>
      s.putIfAbsent('a', new Uint8Array(1), 'text/plain', controller.signal),
    code('unavailable'),
  );
  assert.equal(seen.aborted, true);
});
