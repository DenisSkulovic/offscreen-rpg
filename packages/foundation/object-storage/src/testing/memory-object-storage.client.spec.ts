import assert from 'node:assert/strict';
import { test } from 'vitest';
import { code } from '../../test/fixtures/code.js';
import { maximumObjectBytes } from '../object-storage.types.js';
import { MemoryObjectStorage } from './memory-object-storage.client.js';

// The contract cases of the in-memory test double exported from `./testing`.

const storage = () => new MemoryObjectStorage();

test('OBJ-26 the test double writes once and reads within the limit', async () => {
  const s = storage();
  assert.equal(
    await s.putIfAbsent('a/b', Buffer.from('alpha'), 'text/plain'),
    'written',
  );
  assert.equal(
    await s.putIfAbsent('a/b', Buffer.from('beta'), 'text/plain'),
    'already-exists',
  );
  assert.equal(Buffer.from(await s.get('a/b', 5)).toString(), 'alpha');
  await assert.rejects(() => s.get('a/b', 4), code('too-large'));
  await assert.rejects(() => s.get('a/c', 8), code('missing'));
  assert.equal(
    Buffer.from(await s.get('a/b', maximumObjectBytes)).toString(),
    'alpha',
  );
});

test('OBJ-26 the test double keeps its own copy of the bytes', async () => {
  const s = storage();
  const bytes = Buffer.from('alpha');
  await s.putIfAbsent('k', bytes, 'text/plain');
  bytes.fill(0);
  const read = await s.get('k', 8);
  read.fill(0);
  assert.equal(Buffer.from(await s.get('k', 8)).toString(), 'alpha');
});

test('OBJ-26 the test double refuses what the adapter refuses', async () => {
  const s = storage();
  for (const key of [
    '',
    '/a',
    'a//b',
    'a/../b',
    'a?b',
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
      s.putIfAbsent('k', new Uint8Array(maximumObjectBytes + 1), 'text/plain'),
    code('too-large'),
  );
  await assert.rejects(async () => {
    await Reflect.apply(s.putIfAbsent.bind(s), s, ['k', 'text', 'text/plain']);
  }, TypeError);
  await assert.rejects(
    () => s.putIfAbsent('k', new Uint8Array(1), ''),
    TypeError,
  );
  for (const bad of [0, 1.5, maximumObjectBytes + 1]) {
    await assert.rejects(() => s.get('k', bad), RangeError);
  }
  const aborted = AbortSignal.abort();
  await assert.rejects(
    () => s.putIfAbsent('k', new Uint8Array(1), 'text/plain', aborted),
    code('unavailable'),
  );
  await assert.rejects(() => s.get('k', 8), code('missing'));
  await s.putIfAbsent('k', new Uint8Array(1), 'text/plain');
  await assert.rejects(() => s.get('k', 8, aborted), code('unavailable'));
});

test('OBJ-27 OBJ-34 a deleted object is missing and can be written again', async () => {
  const s = storage();
  await s.putIfAbsent('t/1', Buffer.from('one'), 'text/plain');
  await s.putIfAbsent('t/2', Buffer.from('two'), 'text/plain');
  await s.delete('t/1');
  await assert.rejects(() => s.get('t/1', 8), code('missing'));
  assert.equal(Buffer.from(await s.get('t/2', 8)).toString(), 'two');
  assert.equal(
    await s.putIfAbsent('t/1', Buffer.from('again'), 'text/plain'),
    'written',
  );
});

test('OBJ-26 OBJ-34 deleting an absent key succeeds; an invalid key or an aborted call refuses', async () => {
  const s = storage();
  await s.delete('never/written');
  await assert.rejects(() => s.delete('../x'), code('invalid-key'));
  const aborted = AbortSignal.abort();
  await assert.rejects(() => s.delete('k', aborted), code('unavailable'));
  await s.putIfAbsent('k', Buffer.from('kept'), 'text/plain');
  await assert.rejects(() => s.delete('k', aborted), code('unavailable'));
  assert.equal(Buffer.from(await s.get('k', 8)).toString(), 'kept');
});
