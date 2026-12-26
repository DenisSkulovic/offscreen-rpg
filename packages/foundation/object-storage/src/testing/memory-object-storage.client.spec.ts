import { expect, test } from 'vitest';

import { storageError } from '../../test/fixtures/storage-error.js';
import { maximumObjectBytes } from '../object-storage.types.js';
import { MemoryObjectStorage } from './memory-object-storage.client.js';

// The contract cases of the in-memory test double exported from `./testing`.

function setup() {
  return { storage: new MemoryObjectStorage() };
}

function toText(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString();
}

test('OBJ-26 the test double writes once and reads within the limit', async () => {
  const { storage } = setup();

  const first = await storage.putIfAbsent(
    'a/b',
    Buffer.from('alpha'),
    'text/plain',
  );
  const second = await storage.putIfAbsent(
    'a/b',
    Buffer.from('beta'),
    'text/plain',
  );

  expect([first, second]).toStrictEqual(['written', 'already-exists']);
  expect(toText(await storage.get('a/b', 5))).toBe('alpha');
  expect(toText(await storage.get('a/b', maximumObjectBytes))).toBe('alpha');
});

test.each([
  { fault: 'an object over the limit', key: 'a/b', code: 'too-large' },
  { fault: 'a key with no object', key: 'a/c', code: 'missing' },
])(
  'OBJ-26 the test double answers $fault with $code',
  async ({ key, code }) => {
    const { storage } = setup();
    await storage.putIfAbsent('a/b', Buffer.from('alpha'), 'text/plain');

    const call = storage.get(key, 4);

    await expect(call).rejects.toMatchObject(storageError(code));
  },
);

test('OBJ-26 the test double keeps its own copy of the bytes', async () => {
  const { storage } = setup();
  const bytes = Buffer.from('alpha');
  await storage.putIfAbsent('k', bytes, 'text/plain');
  bytes.fill(0);
  const first = await storage.get('k', 8);
  first.fill(0);

  const second = await storage.get('k', 8);

  expect(toText(second)).toBe('alpha');
});

test.each([
  { key: '' },
  { key: '/a' },
  { key: 'a//b' },
  { key: 'a/../b' },
  { key: 'a?b' },
  { key: 'é' },
  { key: 'a'.repeat(1025) },
])(
  'OBJ-26 the test double refuses the key "$key" on read and on write',
  async ({ key }) => {
    const { storage } = setup();

    const read = storage.get(key, 8);
    const write = storage.putIfAbsent(key, new Uint8Array(1), 'text/plain');

    await expect(read).rejects.toMatchObject(storageError('invalid-key'));
    await expect(write).rejects.toMatchObject(storageError('invalid-key'));
  },
);

test('OBJ-26 the test double refuses bytes over the ceiling', async () => {
  const { storage } = setup();

  const call = storage.putIfAbsent(
    'k',
    new Uint8Array(maximumObjectBytes + 1),
    'text/plain',
  );

  await expect(call).rejects.toMatchObject(storageError('too-large'));
});

test.each([
  {
    input: 'text in place of bytes',
    bytes: 'text',
    contentType: 'text/plain',
    message: 'Object bytes must be a Uint8Array',
  },
  {
    input: 'an empty content type',
    bytes: new Uint8Array(1),
    contentType: '',
    message: 'Object content type is required',
  },
])(
  'OBJ-26 the test double refuses $input with a TypeError',
  async ({ bytes, contentType, message }) => {
    const { storage } = setup();

    const call: unknown = Reflect.apply(
      storage.putIfAbsent.bind(storage),
      storage,
      ['k', bytes, contentType],
    );

    await expect(call).rejects.toMatchObject({ name: 'TypeError', message });
  },
);

test.each([{ limit: 0 }, { limit: 1.5 }, { limit: maximumObjectBytes + 1 }])(
  'OBJ-26 the test double refuses a read limit of $limit',
  async ({ limit }) => {
    const { storage } = setup();

    const call = storage.get('k', limit);

    await expect(call).rejects.toMatchObject({
      name: 'RangeError',
      message: 'Read limit must be an integer from 1 to 33554432',
    });
  },
);

test('OBJ-26 an aborted write is unavailable and stores nothing', async () => {
  const { storage } = setup();

  const call = storage.putIfAbsent(
    'k',
    new Uint8Array(1),
    'text/plain',
    AbortSignal.abort(),
  );

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
  await expect(storage.get('k', 8)).rejects.toMatchObject(
    storageError('missing'),
  );
});

test('OBJ-26 an aborted read of a stored object is unavailable', async () => {
  const { storage } = setup();
  await storage.putIfAbsent('k', new Uint8Array(1), 'text/plain');

  const call = storage.get('k', 8, AbortSignal.abort());

  await expect(call).rejects.toMatchObject(storageError('unavailable'));
});

test('OBJ-18 OBJ-26 OBJ-34 a deleted object is missing and can be written again, and no other is touched', async () => {
  const { storage } = setup();
  await storage.putIfAbsent('t/1', Buffer.from('one'), 'text/plain');
  await storage.putIfAbsent('t/2', Buffer.from('two'), 'text/plain');

  await storage.delete('t/1');

  await expect(storage.get('t/1', 8)).rejects.toMatchObject(
    storageError('missing'),
  );
  expect(toText(await storage.get('t/2', 8))).toBe('two');
  await expect(
    storage.putIfAbsent('t/1', Buffer.from('again'), 'text/plain'),
  ).resolves.toBe('written');
});

test('OBJ-26 OBJ-40 deleting an absent key succeeds', async () => {
  const { storage } = setup();

  await storage.delete('never/written');
});

test.each([
  {
    fault: 'an invalid key',
    key: '../x',
    signal: undefined,
    code: 'invalid-key',
  },
  {
    fault: 'an aborted call on an absent key',
    key: 'other',
    signal: AbortSignal.abort(),
    code: 'unavailable',
  },
  {
    fault: 'an aborted call on a stored key',
    key: 'k',
    signal: AbortSignal.abort(),
    code: 'unavailable',
  },
])(
  'OBJ-26 OBJ-34 delete refuses $fault with $code and removes nothing',
  async ({ key, signal, code }) => {
    const { storage } = setup();
    await storage.putIfAbsent('k', Buffer.from('kept'), 'text/plain');

    const call = storage.delete(key, signal);

    await expect(call).rejects.toMatchObject(storageError(code));
    expect(toText(await storage.get('k', 8))).toBe('kept');
  },
);
