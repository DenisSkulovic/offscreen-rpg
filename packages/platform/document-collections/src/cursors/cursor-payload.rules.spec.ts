import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCursorPayload } from './cursor-payload.rules.js';

const forge = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

test('DC-53 a payload is one JSON object in at most 4,096 base64url characters', () => {
  assert.deepEqual(readCursorPayload(forge({ a: 1 })), { a: 1 });
  const long = forge({ a: 'x'.repeat(3100) });
  assert.ok(long.length > 4096);
  for (const bad of [
    long,
    forge(null),
    forge(7),
    forge([1]),
    Buffer.from('{').toString('base64url'),
    `${forge({ a: 1 })}=`,
  ]) {
    assert.equal(readCursorPayload(bad), undefined, bad.slice(0, 20));
  }
});
