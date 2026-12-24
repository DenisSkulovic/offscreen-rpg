import assert from 'node:assert/strict';
import { test } from 'vitest';
import { StreamGuardError } from './stream-guard.errors.js';
import {
  chargePart,
  isAllowedPart,
  measureValue,
  requireStreamCaps,
} from './stream-guard.rules.js';

const CAPS = {
  events: 8192,
  textUnits: 16384,
  metadataBytes: 512 * 1024,
  rawBytes: 2 * 1024 * 1024,
};
// The original restrictive M/B: still valid caps (the real-adapter refusals under it are an integration witness).
const RESTRICTIVE = { ...CAPS, metadataBytes: 64 * 1024, rawBytes: 256 * 1024 };
/** The rules on a part as given, also one no adapter would produce. */
const charged = (value: object, textId: string | undefined): unknown =>
  Reflect.apply(chargePart, undefined, [value, textId]);
const allowed = (type: string): unknown =>
  Reflect.apply(isAllowedPart, undefined, [{ type }]);

test('MOD-29: invalid or unsafe caps are refused', () => {
  const bad = [
    { ...CAPS, events: 0 },
    { ...CAPS, textUnits: -1 },
    { ...CAPS, metadataBytes: 1.5 },
    { ...CAPS, rawBytes: Number.NaN },
    { ...CAPS, events: Infinity },
    { ...CAPS, rawBytes: Number.MAX_SAFE_INTEGER + 1 },
    { ...CAPS, textUnits: '10' },
    { ...CAPS, rawBytes: CAPS.textUnits - 1 },
    { ...CAPS, events: CAPS.rawBytes + 1 },
    { ...CAPS, textUnits: CAPS.rawBytes + 1 },
    { ...CAPS, metadataBytes: CAPS.rawBytes + 1 },
    { events: 1, textUnits: 1, metadataBytes: 1 },
  ];
  for (const caps of bad) {
    assert.throws(
      () => {
        Reflect.apply(requireStreamCaps, undefined, [caps]);
      },
      (error) =>
        error instanceof StreamGuardError && error.code === 'invalid-caps',
      JSON.stringify(caps),
    );
  }
  for (const caps of [
    CAPS,
    RESTRICTIVE,
    { events: 5, textUnits: 5, metadataBytes: 5, rawBytes: 5 },
  ]) {
    assert.doesNotThrow(() => {
      requireStreamCaps(caps);
    });
  }
});

test('MOD-29: a value is measured as its UTF-8 JSON, an error by name and message', () => {
  assert.equal(measureValue({ a: 'é' }), 10);
  assert.equal(measureValue(undefined), 0);
  assert.equal(
    measureValue(new RangeError('no')),
    Buffer.byteLength('{"name":"RangeError","message":"no"}'),
  );
  assert.throws(
    () => measureValue(1n),
    (error) =>
      error instanceof StreamGuardError && error.code === 'unmeasurable',
  );
});

test('MOD-14 MOD-29: exactly these part types may reach the SDK', () => {
  for (const type of [
    'stream-start',
    'response-metadata',
    'text-start',
    'text-delta',
    'text-end',
    'reasoning-start',
    'reasoning-delta',
    'reasoning-end',
    'tool-input-start',
    'tool-input-delta',
    'tool-input-end',
    'tool-call',
    'finish',
    'ping',
    'error',
  ]) {
    assert.equal(allowed(type), true, type);
  }
  for (const type of [
    'reasoning-file',
    'tool-result',
    'tool-input-error',
    'tool-approval-request',
    'file',
    'raw',
    'source',
    'custom',
  ]) {
    assert.equal(allowed(type), false, type);
  }
});

test('MOD-29: a text delta adds its UTF-16 units and the rest of it as metadata', () => {
  const delta = {
    type: 'text-delta',
    id: '1',
    delta: '\u{1F600}a',
    providerMetadata: {},
  };
  for (const before of [undefined, '1']) {
    assert.deepEqual(charged(delta, before), {
      textId: '1',
      textUnits: 3,
      measured: { type: 'text-delta', id: '1', providerMetadata: {} },
    });
  }
});

test('MOD-29: one text under one id only; another part is measured whole', () => {
  for (const [value, textId] of [
    [{ type: 'text-delta', id: '2', delta: 'x' }, '1'],
    [{ type: 'text-delta', id: '1', delta: 7 }, '1'],
    [{ type: 'text-start', id: '1' }, '1'],
    [{ type: 'text-start', id: '2' }, '1'],
    [{ type: 'text-end', id: '2' }, '1'],
  ] as const) {
    assert.equal(charged(value, textId), undefined);
  }
  for (const value of [
    { type: 'text-start', id: '1' },
    { type: 'text-end', id: '1' },
  ]) {
    assert.deepEqual(charged(value, undefined), {
      textId: '1',
      textUnits: 0,
      measured: value,
    });
  }
  const other = { type: 'finish' };
  assert.deepEqual(charged(other, '1'), {
    textId: '1',
    textUnits: 0,
    measured: other,
  });
});
