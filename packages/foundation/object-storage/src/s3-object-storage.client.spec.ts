import { setImmediate as turn } from 'node:timers/promises';

import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { expect, test, vi } from 'vitest';

import { body, sample } from '../test/fixtures/body.js';
import type { BodyLog } from '../test/fixtures/body.js';
import { causeOf, failure, thrownBy } from '../test/fixtures/failure.js';
import { CALLS, OPERATIONS } from '../test/fixtures/s3-calls.js';
import {
  abortingThen,
  clientOf,
  heldStore,
  losingPutAcknowledgements,
  memoryStore,
  throwing,
} from '../test/fixtures/s3-store.js';
import type { Send } from '../test/fixtures/s3-store.js';
import { measurements } from '../test/fixtures/measurements.js';
import { storageError } from '../test/fixtures/storage-error.js';
import { ObjectStorageError } from './object-storage.errors.js';
import { S3ObjectStorage } from './s3-object-storage.client.js';

// The adapter with the SDK client replaced at its `send` boundary: real command objects and an
// in-memory store that answers as S3 does. The store's own atomicity is proven against a real
// S3-compatible server in test/integration, not here.

const CEILING = 32 * 1024 * 1024;
/** The longest key that the prefix `p` leaves within 1024 bytes. */
const LONGEST = 'a'.repeat(1022);
/** Storage over a stubbed store, with the deadline's timer faked, and what its calls record. */
function setup({
  send,
  prefix,
}: { readonly send?: Send; readonly prefix?: string } = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const collect = measurements();
  const store = memoryStore();
  const { client, sent } = clientOf(send ?? store.send);
  return {
    client,
    collect,
    sent,
    objects: store.objects,
    store,
    storage: new S3ObjectStorage(client, 'bucket', prefix),
  };
}

test.each([
  { bucket: 'Bucket', prefix: undefined, refused: 'bucket name' },
  { bucket: 'bucket', prefix: 'tenant/', refused: 'prefix' },
])(
  'OBJ-6 OBJ-7 a storage is not made with an invalid $refused',
  ({ bucket, prefix, refused }) => {
    const { client } = setup();

    expect(() => new S3ObjectStorage(client, bucket, prefix)).toThrow(
      expect.objectContaining({
        name: 'TypeError',
        message: `S3 object storage ${refused} is invalid`,
      }),
    );
  },
);

test('OBJ-8 OBJ-37 each prefix on a bucket stores, reads and deletes only its own objects', async () => {
  const { client, sent, objects, storage } = setup();
  const tenant = new S3ObjectStorage(client, 'bucket', 'tenant/a');
  const other = new S3ObjectStorage(client, 'bucket', 'tenant/b');
  await storage.putIfAbsent('k/1', Buffer.from('plain'), 'text/plain');
  await tenant.putIfAbsent('k/1', Buffer.from('a'), 'text/plain');
  expect([...objects.keys()]).toStrictEqual(['k/1', 'tenant/a/k/1']);

  const read = await tenant.get('k/1', 8);
  await expect(other.get('k/1', 8)).rejects.toMatchObject(
    storageError('missing'),
  );
  await tenant.delete('k/1');

  expect(Buffer.from(read).toString()).toBe('a');
  expect([...objects.keys()]).toStrictEqual(['k/1']);
  expect(new Set(sent.map((command) => command.input.Bucket))).toStrictEqual(
    new Set(['bucket']),
  );
});

// Accepted, not built: a storage under `tenant` reads `a/k` of the one under `tenant/a`.
test.todo(
  'OBJ-37 a storage never reads or deletes an object of one whose prefix lies inside its own',
);

test.each(OPERATIONS)(
  'OBJ-9 OBJ-21 OBJ-34 $operation sends nothing for an invalid key, a key too long under its prefix or an aborted signal',
  async ({ operation }) => {
    const { sent, storage } = setup({ prefix: 'p' });

    const invalid = CALLS[operation](storage, { key: '../a' });
    const long = CALLS[operation](storage, { key: `${LONGEST}a` });
    const aborted = CALLS[operation](storage, { signal: AbortSignal.abort() });

    await expect(invalid).rejects.toMatchObject(storageError('invalid-key'));
    await expect(long).rejects.toMatchObject(storageError('invalid-key'));
    await expect(aborted).rejects.toMatchObject(storageError('unavailable'));
    expect(sent).toStrictEqual([]);
  },
);

test('OBJ-15 OBJ-20 bytes that are not bytes and a read limit out of range are refused before anything is sent', async () => {
  const { sent, storage } = setup();

  const put: unknown = Reflect.apply(
    storage.putIfAbsent.bind(storage),
    storage,
    ['a', 'text', 'text/plain'],
  );
  const read = storage.get('a', 0);

  await expect(put).rejects.toMatchObject({ name: 'TypeError' });
  await expect(read).rejects.toMatchObject({ name: 'RangeError' });
  expect(sent).toStrictEqual([]);
});

test('OBJ-10 OBJ-11 OBJ-16 a first put stores the bytes and content type, and a second leaves them unchanged', async () => {
  const { objects, storage } = setup();

  const first = await storage.putIfAbsent(
    'objects/a.bin',
    Buffer.from('wxyz'),
    'application/octet-stream',
  );
  const second = await storage.putIfAbsent(
    'objects/a.bin',
    Buffer.from('nope'),
    'text/plain',
  );

  expect([first, second]).toStrictEqual(['written', 'already-exists']);
  expect(objects.get('objects/a.bin')).toStrictEqual({
    body: Buffer.from('wxyz'),
    contentType: 'application/octet-stream',
  });
  await expect(storage.get('objects/a.bin', 4)).resolves.toStrictEqual(
    new Uint8Array(Buffer.from('wxyz')),
  );
});

test.each([
  { operation: 'putIfAbsent', thrown: failure('Conflict', 409) },
  { operation: 'putIfAbsent', thrown: failure('NoSuchKey', 404) },
  { operation: 'putIfAbsent', thrown: failure('AccessDenied', 403) },
  { operation: 'putIfAbsent', thrown: failure('InternalError', 500) },
  { operation: 'putIfAbsent', thrown: failure('SlowDown', 503) },
  { operation: 'putIfAbsent', thrown: 'boom' },
  { operation: 'putIfAbsent', thrown: null },
  { operation: 'get', thrown: failure('NoSuchBucket', 404) },
  { operation: 'get', thrown: failure('AccessDenied', 403) },
  { operation: 'get', thrown: failure('InternalError', 500) },
  { operation: 'get', thrown: 'NoSuchKey' },
  { operation: 'get', thrown: undefined },
  { operation: 'delete', thrown: failure('InternalError', 500) },
  { operation: 'delete', thrown: failure('NoSuchKey', 404) },
] as const)(
  'OBJ-13 OBJ-18 OBJ-25 OBJ-34 OBJ-39 OBJ-41 OBJ-43 a $operation that fails with $thrown is unavailable after one attempt and keeps it as the cause',
  async ({ operation, thrown }) => {
    const { sent, storage } = setup({ send: throwing(thrown) });

    const error = await thrownBy(CALLS[operation](storage));

    expect(error).toBeInstanceOf(ObjectStorageError);
    expect(error).toMatchObject({
      ...storageError('unavailable'),
      message: 'unavailable',
    });
    expect(causeOf(error)).toBe(thrown);
    expect(sent).toHaveLength(1);
  },
);

test('OBJ-13 a put whose acknowledgement is lost is unavailable, and reading the key settles it', async () => {
  const { storage } = setup({
    send: losingPutAcknowledgements(memoryStore().send),
  });

  const error = await thrownBy(
    storage.putIfAbsent('a', Buffer.from('v'), 'text/plain'),
  );

  expect(error).toMatchObject(storageError('unavailable'));
  await expect(storage.get('a', 4)).resolves.toStrictEqual(
    new Uint8Array(Buffer.from('v')),
  );
});

test.each([
  {
    operation: 'putIfAbsent',
    arriving: 'an acknowledgement',
    answer: () => ({}),
  },
  { operation: 'delete', arriving: 'an acknowledgement', answer: () => ({}) },
  {
    operation: 'putIfAbsent',
    arriving: 'already-exists',
    answer: throwing(failure('PreconditionFailed', 412)),
  },
  {
    operation: 'get',
    arriving: 'missing',
    answer: throwing(failure('NoSuchKey', 404)),
  },
] as const)(
  'OBJ-13 OBJ-18 OBJ-22 OBJ-34 OBJ-41 a $operation aborted as $arriving arrives is unavailable',
  async ({ operation, answer }) => {
    const controller = new AbortController();
    const { storage } = setup({ send: abortingThen(controller, answer) });

    const call = CALLS[operation](storage, { signal: controller.signal });

    await expect(call).rejects.toMatchObject(storageError('unavailable'));
  },
);

test('OBJ-14 OBJ-25 OBJ-30 OBJ-42 bytes over the ceiling are too-large, with no cause, and nothing is sent', async () => {
  const { sent, storage } = setup();

  const error = await thrownBy(
    storage.putIfAbsent('a', new Uint8Array(CEILING + 1).fill(7), 'text/plain'),
  );

  expect(error).toBeInstanceOf(ObjectStorageError);
  expect(error).toMatchObject({ code: 'too-large', message: 'too-large' });
  expect(causeOf(error)).toBeUndefined();
  expect(sent).toStrictEqual([]);
});

test('OBJ-9 OBJ-14 a stored key of exactly 1024 bytes and bytes of exactly the ceiling are sent', async () => {
  const { sent, storage } = setup({ prefix: 'p' });

  await storage.putIfAbsent(LONGEST, new Uint8Array(CEILING), 'text/plain');

  expect(sent).toHaveLength(1);
});

test('OBJ-17 an answered body over the limit of the caller is too-large', async () => {
  const { storage } = setup({ send: () => ({ Body: body(sample(4)) }) });

  const call = storage.get('a', 3);

  await expect(call).rejects.toMatchObject(storageError('too-large'));
});

test('OBJ-18 OBJ-25 OBJ-43 NoSuchKey answered with 404 is missing and keeps it as the cause', async () => {
  const absent = failure('NoSuchKey', 404);
  const { storage } = setup({ send: throwing(absent) });

  const error = await thrownBy(storage.get('a', 8));

  expect(error).toMatchObject(storageError('missing'));
  expect(causeOf(error)).toBe(absent);
});

test('OBJ-19 OBJ-25 a read answered with no response at all is unavailable', async () => {
  const { storage } = setup({ send: () => undefined });

  const call = storage.get('a', 8);

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
});

test('OBJ-22 an abort between the answer and the body read destroys the body and is unavailable', async () => {
  const controller = new AbortController();
  const log: BodyLog = {};
  const { storage } = setup({
    send: abortingThen(controller, () => ({
      Body: body(sample(4), log),
      ContentLength: 4,
    })),
  });

  const call = storage.get('a.bin', 8, controller.signal);

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
  expect(log.destroyed).toBe(true);
});

test('OBJ-22 OBJ-24 an abort while the request is pending reaches it, and the call rejects only after it settles', async () => {
  const held = heldStore();
  const { storage } = setup({ send: held.send });
  const controller = new AbortController();
  let settled = false;
  const pending = thrownBy(
    CALLS.get(storage, { signal: controller.signal }),
  ).finally(() => {
    settled = true;
  });
  await turn();

  controller.abort();
  await turn();

  expect(held.signals.map((signal) => signal.aborted)).toStrictEqual([true]);
  expect(settled).toBe(false);
  held.release();
  await expect(pending).resolves.toMatchObject(storageError('unavailable'));
});

test.each(OPERATIONS)(
  'OBJ-23 the call deadline aborts a $operation in progress at 30 s and not before',
  async ({ operation }) => {
    const held = heldStore();
    const { storage } = setup({ send: held.send });
    const pending = thrownBy(CALLS[operation](storage));
    await turn();
    vi.advanceTimersByTime(29_999);
    expect(held.signals.map((signal) => signal.aborted)).toStrictEqual([false]);

    vi.advanceTimersByTime(1);

    expect(held.signals.map((signal) => signal.aborted)).toStrictEqual([true]);
    held.release();
    await expect(pending).resolves.toMatchObject(storageError('unavailable'));
  },
);

test('OBJ-28 only object creation, read and delete requests are sent, and every creation is conditional', async () => {
  const { sent, storage } = setup();

  await storage.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await storage.putIfAbsent('a', Buffer.from('2'), 'text/plain');
  await storage.get('a', 4);
  await thrownBy(storage.get('b', 4));
  await storage.delete('a');

  expect(
    sent.map((command) => [
      command.constructor.name,
      Reflect.get(command.input, 'IfNoneMatch') as unknown,
    ]),
  ).toStrictEqual([
    ['PutObjectCommand', '*'],
    ['PutObjectCommand', '*'],
    ['GetObjectCommand', undefined],
    ['GetObjectCommand', undefined],
    ['DeleteObjectCommand', undefined],
  ]);
});

test('OBJ-32 destroy destroys the SDK client, once per call of it and not before', () => {
  const { client, storage } = setup();
  const destroy = vi.spyOn(client, 'destroy');
  expect(destroy.mock.calls).toStrictEqual([]);

  storage.destroy();

  expect(destroy.mock.calls).toStrictEqual([[]]);
});

test('OBJ-34 OBJ-40 delete removes the object under its stored key, and a key with no object also succeeds', async () => {
  const { sent, storage } = setup({ prefix: 'p' });
  await storage.putIfAbsent('a', Buffer.from('1'), 'text/plain');

  await storage.delete('a');
  await storage.delete('a');

  await expect(storage.get('a', 4)).rejects.toMatchObject(
    storageError('missing'),
  );
  expect(
    sent
      .filter((command) => command instanceof DeleteObjectCommand)
      .map((command): unknown => command.input),
  ).toStrictEqual([
    { Bucket: 'bucket', Key: 'p/a' },
    { Bucket: 'bucket', Key: 'p/a' },
  ]);
});

test('OBJ-46 OBJ-47 the calls are measured as put, get and delete, and already-exists is a completed put', async () => {
  const { collect, storage } = setup();

  await storage.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await storage.putIfAbsent('a', Buffer.from('1'), 'text/plain');
  await storage.get('a', 4);
  await storage.delete('a');

  const recorded = await collect();
  expect(
    recorded.map(({ attributes, count }) => [
      attributes['offscreen.object_storage.operation'],
      attributes['offscreen.object_storage.outcome'],
      count,
    ]),
  ).toStrictEqual([
    ['put', 'completed', 2],
    ['get', 'completed', 1],
    ['delete', 'completed', 1],
  ]);
});
