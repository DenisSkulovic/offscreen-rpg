import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choosePinMode } from './pin-mode.rules.js';

test('DC-89 an edition is pinned eager only within 64 MiB and 500 bodies of unindexed text', () => {
  const texts = (count: number, bytes: number) =>
    Array.from({ length: count }, () => ({ byte_length: bytes }));
  const mib = 1024 * 1024;
  assert.equal(choosePinMode([]), 'eager');
  assert.equal(choosePinMode(texts(500, 1)), 'eager');
  assert.equal(choosePinMode(texts(8, 8 * mib)), 'eager');
  assert.equal(choosePinMode(texts(501, 1)), 'on-demand');
  assert.equal(choosePinMode(texts(9, 8 * mib)), 'on-demand');
  assert.equal(
    choosePinMode([...texts(8, 8 * mib), ...texts(1, 1)]),
    'on-demand',
  );
});
