import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { body, sample, type BodyLog } from '../test/fixtures/body.js';
import { code } from '../test/fixtures/code.js';
import { failure } from '../test/fixtures/failure.js';
import { ObjectStorageError } from './object-storage.errors.js';
import { S3ObjectStorage } from './s3-object-storage.client.js';

// The adapter with the SDK client replaced at its `send` boundary: real command objects and an
// in-memory store that answers as S3 does. The store's own atomicity is proven against a real
// S3-compatible server in test/integration, not here.

/** The storage failure of that code which kept what the SDK threw. */
const causedBy = (expected: string, cause: unknown) => (error: unknown) =>
  code(expected)(error) && error instanceof Error && error.cause === cause;

const ceiling = 32 * 1024 * 1024;

interface Options {
  abortSignal: AbortSignal;
}
type Send = (command: object, options: Options) => unknown;

/** A real SDK client whose `send` is the given function. */
function clientOf(send: Send) {
  const client = new S3Client({ region: 'us-east-1' });
  Object.defineProperty(client, 'send', {
    value: async (command: object, options: Options) =>
      await send(command, options),
  });
  return client;
}

const storageOf = (send: Send, prefix?: string) =>
  new S3ObjectStorage(clientOf(send), 'bucket', prefix);

const throwing = (thrown: unknown) =>
  storageOf(() => {
    throw thrown;
  });

/** A store that counts what it is sent and answers every request. */
function counting(prefix?: string) {
  const count = { sent: 0 };
  const storage = storageOf(() => {
    count.sent += 1;
    return {};
  }, prefix);
  return { storage, count };
}

/** In-memory conditional-create store behind the SDK `send` boundary. */
function memory() {
  const objects = new Map<string, { body: Buffer; contentType: unknown }>();
  const commands: (
    PutObjectCommand | GetObjectCommand | DeleteObjectCommand
  )[] = [];
  const send = (command: object) => {
    if (command instanceof PutObjectCommand) {
      commands.push(command);
      const { Key, Body, ContentType, IfNoneMatch } = command.input;
      if (IfNoneMatch !== '*') {
        throw new Error('unconditional put');
      }
      if (objects.has(String(Key))) {
        throw failure('PreconditionFailed', 412);
      }
      assert.ok(Body instanceof Uint8Array);
      objects.set(String(Key), {
        body: Buffer.from(Body),
        contentType: ContentType,
      });
      return {};
    }
    if (command instanceof GetObjectCommand) {
      commands.push(command);
      const stored = objects.get(String(command.input.Key));
      if (!stored) {
        throw failure('NoSuchKey', 404);
      }
      return {
        Body: body(stored.body, {}, 2),
        ContentLength: stored.body.length,
      };
    }
    if (command instanceof DeleteObjectCommand) {
      commands.push(command);
      objects.delete(String(command.input.Key));
      return {};
    }
    throw new Error('unexpected command');
  };
  return { objects, commands, send };
}

const turn = () => new Promise((resolve) => setImmediate(resolve));

test('OBJ-6 OBJ-7 the storage refuses an invalid bucket name or prefix', () => {
  const client = clientOf(() => ({}));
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
    assert.throws(() => new S3ObjectStorage(client, bucket), TypeError, bucket);
  }
  for (const prefix of ['tenant/', ' tenant', '///', 'a//b', 'a b', '']) {
    assert.throws(
      () => new S3ObjectStorage(client, 'bucket', prefix),
      TypeError,
      JSON.stringify(prefix),
    );
  }
  new S3ObjectStorage(client, 'abc');
  new S3ObjectStorage(client, 'a'.repeat(63));
  new S3ObjectStorage(client, 'my.bucket-1', 'a/b');
});

test('OBJ-8 a prefix is joined to the key; without one the key is stored as given', async () => {
  const m = memory();
  const plain = storageOf(m.send);
  const tenant = storageOf(m.send, 'tenant/a');
  const other = storageOf(m.send, 'tenant/b');
  await plain.putIfAbsent('k/1', Buffer.from('plain'), 'text/plain');
  await tenant.putIfAbsent('k/1', Buffer.from('a'), 'text/plain');
  assert.deepEqual([...m.objects.keys()], ['k/1', 'tenant/a/k/1']);
  assert.equal(Buffer.from(await tenant.get('k/1', 8)).toString(), 'a');
  await assert.rejects(() => other.get('k/1', 8), code('missing'));
  await tenant.delete('k/1');
  assert.deepEqual([...m.objects.keys()], ['k/1']);
  assert.deepEqual(
    m.commands.map((command) => command.input.Bucket),
    m.commands.map(() => 'bucket'),
  );
});

test('OBJ-9 an invalid key or a stored key over 1024 bytes fails with invalid-key and sends nothing', async () => {
  const { storage, count } = counting();
  for (const key of ['', 'a/../b', 'é']) {
    await assert.rejects(() => storage.get(key, 8), code('invalid-key'), key);
    await assert.rejects(
      () => storage.putIfAbsent(key, new Uint8Array(1), 'text/plain'),
      code('invalid-key'),
      key,
    );
    await assert.rejects(() => storage.delete(key), code('invalid-key'), key);
  }
  const prefixed = counting('p');
  const longest = 'a'.repeat(1024 - 2);
  await assert.rejects(
    () =>
      prefixed.storage.putIfAbsent(
        `${longest}a`,
        new Uint8Array(1),
        'text/plain',
      ),
    code('invalid-key'),
  );
  await assert.rejects(
    () => prefixed.storage.get(`${longest}a`, 8),
    code('invalid-key'),
  );
  assert.equal(count.sent + prefixed.count.sent, 0);
  await prefixed.storage.putIfAbsent(longest, new Uint8Array(1), 'text/plain');
  assert.equal(prefixed.count.sent, 1);
});

test('OBJ-10 OBJ-11 a first put stores the bytes and content type; a second leaves them unchanged', async () => {
  const m = memory();
  const s = storageOf(m.send);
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

test('OBJ-13 OBJ-25 a refused, failed or unacknowledged put is unavailable, and reading the key settles it', async () => {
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
      causedBy('unavailable', thrown),
    );
  }
  // The store commits and the acknowledgement is lost: unavailable now; reading the key settles it.
  const m = memory();
  let lose = true;
  const s = storageOf((command) => {
    const answer = m.send(command);
    if (lose && command instanceof PutObjectCommand) {
      lose = false;
      throw new Error('connection reset');
    }
    return answer;
  });
  await assert.rejects(
    () => s.putIfAbsent('a', Buffer.from('v'), 'text/plain'),
    code('unavailable'),
  );
  assert.equal(Buffer.from(await s.get('a', 4)).toString(), 'v');
});

test('OBJ-13 a put aborted after its request was sent is unavailable even when the store acknowledges it', async () => {
  const controller = new AbortController();
  const s = storageOf(() => {
    controller.abort();
    return {};
  });
  await assert.rejects(
    () =>
      s.putIfAbsent('a', new Uint8Array(1), 'text/plain', controller.signal),
    code('unavailable'),
  );
});

test('OBJ-13 OBJ-18 OBJ-22 an answer that arrives with the abort says neither already-exists nor missing', async () => {
  for (const [answer, call] of [
    [
      failure('PreconditionFailed', 412),
      (s: S3ObjectStorage, signal: AbortSignal) =>
        s.putIfAbsent('a', new Uint8Array(1), 'text/plain', signal),
    ],
    [
      failure('NoSuchKey', 404),
      (s: S3ObjectStorage, signal: AbortSignal) => s.get('a', 8, signal),
    ],
  ] as const) {
    const controller = new AbortController();
    const s = storageOf(() => {
      controller.abort();
      throw answer;
    });
    await assert.rejects(
      () => call(s, controller.signal),
      code('unavailable'),
      answer.name,
    );
  }
});

test('OBJ-14 OBJ-15 OBJ-30 oversize bytes, non-bytes and an empty content type are refused before sending', async () => {
  const { storage, count } = counting();
  await assert.rejects(
    () => storage.putIfAbsent('a', new Uint8Array(ceiling + 1), 'text/plain'),
    code('too-large'),
  );
  await assert.rejects(async () => {
    await Reflect.apply(storage.putIfAbsent.bind(storage), storage, [
      'a',
      'text',
      'text/plain',
    ]);
  }, TypeError);
  await assert.rejects(
    () => storage.putIfAbsent('a', new Uint8Array(1), ''),
    TypeError,
  );
  assert.equal(count.sent, 0);
  await storage.putIfAbsent('a', new Uint8Array(ceiling), 'text/plain');
  assert.equal(count.sent, 1);
});

test('OBJ-16 OBJ-17 get reads the answered body within the limit of the caller', async () => {
  const s = storageOf(() => ({ Body: body(sample(4)) }));
  assert.deepEqual(await s.get('a', 4), sample(4));
  await assert.rejects(() => s.get('a', 3), code('too-large'));
});

test('OBJ-18 OBJ-25 NoSuchKey answered with 404 is missing; every other failure is unavailable', async () => {
  const absent = failure('NoSuchKey', 404);
  await assert.rejects(
    () => throwing(absent).get('a', 8),
    causedBy('missing', absent),
  );
  for (const thrown of [
    failure('NoSuchBucket', 404),
    failure('AccessDenied', 403),
    'NoSuchKey',
    undefined,
  ]) {
    await assert.rejects(
      () => throwing(thrown).get('a', 8),
      code('unavailable'),
    );
  }
});

test('OBJ-19 OBJ-25 a read answered with no response at all is unavailable', async () => {
  await assert.rejects(
    () => storageOf(() => undefined).get('a', 8),
    code('unavailable'),
  );
});

test('OBJ-20 a read limit that is not an integer from 1 to the ceiling is a RangeError and sends nothing', async () => {
  const { storage, count } = counting();
  for (const bad of [0, 1.5, ceiling + 1]) {
    await assert.rejects(() => storage.get('a', bad), RangeError, String(bad));
  }
  assert.equal(count.sent, 0);
});

test('OBJ-21 an already aborted call sends nothing', async () => {
  const { storage, count } = counting();
  const aborted = AbortSignal.abort();
  await assert.rejects(
    () => storage.get('a.bin', 8, aborted),
    code('unavailable'),
  );
  await assert.rejects(
    () =>
      storage.putIfAbsent('a.bin', new Uint8Array(1), 'text/plain', aborted),
    code('unavailable'),
  );
  await assert.rejects(
    () => storage.delete('a.bin', aborted),
    code('unavailable'),
  );
  assert.equal(count.sent, 0);
});

test('OBJ-22 an abort between the answer and the body read is honoured', async () => {
  const controller = new AbortController();
  const log: BodyLog = {};
  const s = storageOf(() => {
    controller.abort();
    return { Body: body(sample(4), log), ContentLength: 4 };
  });
  await assert.rejects(
    () => s.get('a.bin', 8, controller.signal),
    code('unavailable'),
  );
  assert.equal(log.destroyed, true);
});

test('OBJ-22 OBJ-24 an abort while the request is pending rejects only after the request settles', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let seen: AbortSignal | undefined;
  const s = storageOf(async (_command, options) => {
    seen = options.abortSignal;
    await gate;
    throw Object.assign(new Error('aborted'), { name: 'AbortError' });
  });
  const controller = new AbortController();
  let settled = false;
  const pending = s.get('a.bin', 8, controller.signal).then(
    () => (settled = true),
    () => (settled = true),
  );
  await turn();
  controller.abort();
  await turn();
  assert.equal(seen?.aborted, true, 'handler receives the combined signal');
  assert.equal(
    settled,
    false,
    'wrapper does not complete before the handler settles',
  );
  release();
  await pending;
  assert.equal(settled, true);
});

test('OBJ-23 the call deadline aborts a call in progress and never a finished one', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  let seen: AbortSignal | undefined;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const s = storageOf(async (_command, options) => {
    seen = options.abortSignal;
    await gate;
    throw new Error('deadline');
  });
  const pending = s.get('a.bin', 8).catch((error: unknown) => error);
  await turn();
  assert.equal(seen?.aborted, false);
  vi.advanceTimersByTime(29_999);
  assert.equal(seen.aborted, false);
  vi.advanceTimersByTime(1);
  assert.equal(seen.aborted, true);
  release();
  assert.ok(code('unavailable')(await pending));

  let signal: AbortSignal | undefined;
  const ok = storageOf((_command, options) => {
    signal = options.abortSignal;
    return { Body: body(sample(2)), ContentLength: 2 };
  });
  await ok.get('a.bin', 8);
  vi.advanceTimersByTime(60_000);
  assert.equal(signal?.aborted, false, 'timer cleared after completion');
});

test('OBJ-23 a put and a delete are under the call deadline, cleared when they finish', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const calls = [
    (s: S3ObjectStorage) => s.putIfAbsent('a', new Uint8Array(1), 'text/plain'),
    (s: S3ObjectStorage) => s.delete('a'),
  ];
  for (const call of calls) {
    // A store that answers only once the request has been aborted.
    const slow = storageOf(
      (_command, options) =>
        new Promise((resolve) => {
          options.abortSignal.addEventListener('abort', resolve);
        }),
    );
    const pending = assert.rejects(() => call(slow), code('unavailable'));
    await turn();
    vi.advanceTimersByTime(30_000);
    await pending;

    let signal: AbortSignal | undefined;
    await call(
      storageOf((_command, options) => {
        signal = options.abortSignal;
        return {};
      }),
    );
    vi.advanceTimersByTime(60_000);
    assert.equal(signal?.aborted, false);
  }
});

test('OBJ-25 a failure carries its code as message and the underlying error as cause', async () => {
  const underlying = failure('InternalError', 500);
  const error = await throwing(underlying)
    .get('a', 8)
    .catch((e: unknown) => e);
  assert.ok(error instanceof ObjectStorageError);
  assert.equal(error.code, 'unavailable');
  assert.equal(error.message, 'unavailable');
  assert.equal(error.cause, underlying);
  const oversize = await counting()
    .storage.putIfAbsent('a', new Uint8Array(ceiling + 1).fill(7), 'text/plain')
    .catch((e: unknown) => e);
  assert.ok(oversize instanceof ObjectStorageError);
  assert.equal(oversize.message, 'too-large');
  assert.equal(oversize.cause, undefined);
});

test('OBJ-28 only object creation, read and delete requests are sent', async () => {
  const m = memory();
  const s = storageOf(m.send);
  await s.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await s.putIfAbsent('a', Buffer.from('2'), 'text/plain');
  await s.get('a', 4);
  await s.get('b', 4).catch(() => undefined);
  await s.delete('a');
  assert.deepEqual(
    m.commands.map((c) => [
      c.constructor.name,
      c instanceof PutObjectCommand ? c.input.IfNoneMatch : undefined,
    ]),
    [
      ['PutObjectCommand', '*'],
      ['PutObjectCommand', '*'],
      ['GetObjectCommand', undefined],
      ['GetObjectCommand', undefined],
      ['DeleteObjectCommand', undefined],
    ],
  );
});

test('OBJ-32 destroy destroys the SDK client, once per call of it and not before', () => {
  const client = clientOf(() => ({}));
  let destroyed = 0;
  Object.defineProperty(client, 'destroy', {
    value: () => (destroyed += 1),
  });
  const s = new S3ObjectStorage(client, 'bucket');
  assert.equal(destroyed, 0);
  s.destroy();
  assert.equal(destroyed, 1);
});

test('OBJ-34 delete removes the object once, and a key with no object also succeeds', async () => {
  const m = memory();
  const s = storageOf(m.send, 'p');
  await s.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await s.delete('a');
  await s.delete('a');
  await assert.rejects(() => s.get('a', 4), code('missing'));
  const sent = m.commands.filter((c) => c instanceof DeleteObjectCommand);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0]?.input, { Bucket: 'bucket', Key: 'p/a' });
});

test('OBJ-25 OBJ-34 a failed or aborted delete is unavailable after one attempt; an invalid key sends nothing', async () => {
  let sent = 0;
  const refused = failure('InternalError', 500);
  const s = storageOf(() => {
    sent += 1;
    throw refused;
  });
  await assert.rejects(() => s.delete('a'), causedBy('unavailable', refused));
  assert.equal(sent, 1);
  await assert.rejects(() => s.delete('../a'), code('invalid-key'));
  await assert.rejects(
    () => s.delete('a', AbortSignal.abort()),
    code('unavailable'),
  );
  assert.equal(sent, 1);
  const controller = new AbortController();
  const late = storageOf(() => {
    controller.abort();
    return {};
  });
  await assert.rejects(
    () => late.delete('a', controller.signal),
    code('unavailable'),
  );
});
