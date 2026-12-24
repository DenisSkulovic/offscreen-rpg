import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import * as root from '@offscreen/text-versioning';
import * as tables from '@offscreen/text-versioning/db';
import * as store from '@offscreen/text-versioning/store';
import { test } from 'vitest';

// The built package, as a consumer resolves it.
const consumer = createRequire(__filename);
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();

/** Whether `value` has exactly the names of `entry`, each holding the same kind of value. */
const isLike = <Entry extends object>(
  value: unknown,
  entry: Entry,
): value is Entry =>
  typeof value === 'object' &&
  value !== null &&
  isDeepStrictEqual(Object.keys(value).sort(), exportsOf(entry)) &&
  exportsOf(entry).every(
    (name) =>
      typeof Reflect.get(value, name) === typeof Reflect.get(entry, name),
  );

/** What `require` gives for the entry that `imported` is the import of. */
function requireEntry<Entry extends object>(
  name: string,
  imported: Entry,
): Entry {
  const required: unknown = consumer(name);
  assert.ok(isLike(required, imported));
  return required;
}

test('TV-25 the root exposes exactly its eight runtime names', () => {
  assert.deepEqual(exportsOf(root), [
    'CHAIN_POLICY',
    'CodecBusyError',
    'CorruptContentError',
    'MAX_TEXT_BYTES',
    'acceptDelta',
    'calculateDigest',
    'createTextEncoding',
    'deltaAllowed',
  ]);
});

test('TV-43 the store entry exposes exactly its factory', () => {
  assert.deepEqual(exportsOf(store), ['createTextStore']);
});

test('TV-44 the db entry exposes exactly the two tables', () => {
  assert.deepEqual(exportsOf(tables), ['storedText', 'textScope']);
});

test('TV-16 a CommonJS consumer can require the db and store entries', () => {
  const db = requireEntry('@offscreen/text-versioning/db', tables);
  assert.ok(db.storedText);
  const { createTextStore } = requireEntry(
    '@offscreen/text-versioning/store',
    store,
  );
  assert.equal(typeof createTextStore().putTexts, 'function');
  assert.equal(typeof createTextStore().readTexts, 'function');
});

test('TV-16 an ES-module consumer imports the named exports of every entry', () => {
  assert.equal(typeof root.CorruptContentError, 'function');
  assert.equal(typeof root.calculateDigest, 'function');
  assert.equal(typeof store.createTextStore().putTexts, 'function');
  assert.ok(tables.storedText);
});

test('TV-16 CommonJS require() of the built entry round-trips a delta chain', async () => {
  const cjs = requireEntry('@offscreen/text-versioning', root);
  const codec = cjs.createTextEncoding();
  const t0 = 'word '.repeat(4_000);
  const t1 = `${t0} more`;
  const first = await codec.encodeFull(t0);
  const delta = await codec.encodeDelta(t1, t0);
  const digest = cjs.calculateDigest(t1);
  assert.equal(await codec.decodeChain([first, delta], digest), t1);
});
