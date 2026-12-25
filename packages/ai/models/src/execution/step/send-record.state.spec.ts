import assert from 'node:assert/strict';
import { test } from 'vitest';
import { SendRecordState } from './send-record.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('MOD-17: the record remembers that the permit was asked and whether it refused, giving the port the bytes', () => {
  const bytes = new Uint8Array([1]);
  for (const permitted of [true, false]) {
    const seen: Uint8Array[] = [];
    const record = new SendRecordState({
      consume: (given) => (seen.push(given), permitted),
    });
    assert.deepEqual([record.asked, record.refused], [false, false]);
    assert.equal(record.consume(bytes), permitted);
    assert.deepEqual([record.asked, record.refused], [true, !permitted]);
    assert.deepEqual(seen, [bytes]);
  }
});

test('MOD-20 MOD-61: the first id is reported once; the outcome keeps it and the first different one', async () => {
  const reported: string[] = [];
  const record = new SendRecordState({
    consume: () => true,
    onEffectId: (id) => void reported.push(id),
  });
  for (const id of ['a', 'a', 'b', 'c']) {
    record.onEffectId(id);
  }
  await tick();
  assert.deepEqual(record.effectIds, ['a', 'b']);
  assert.deepEqual(reported, ['a']);
});

test('MOD-20 MOD-62: a throwing, rejecting or missing port never reaches the caller', async () => {
  for (const failing of [
    () => {
      throw new Error('boom');
    },
    () => Promise.reject(new Error('boom')),
    undefined,
  ]) {
    const record = new SendRecordState({
      consume: () => true,
      ...(failing && { onEffectId: failing }),
    });
    assert.doesNotThrow(() => {
      record.onEffectId('g');
    });
  }
  // A thrown or unhandled failure would fail the file here.
  await tick();
});

test('MOD-20 MOD-60: the first non-empty response id of the stream is reported, once, off the reporting path', async () => {
  const reported: string[] = [];
  const record = new SendRecordState({
    consume: () => true,
    onEffectId: (id) => void reported.push(id),
  });
  for (const streamed of [
    { type: 'text-start', id: 'text' },
    { type: 'response-metadata' },
    { type: 'response-metadata', id: '' },
    { type: 'response-metadata', id: 7 },
    { type: 'response-metadata', id: 'first' },
    { type: 'response-metadata', id: 'second' },
  ]) {
    record.readStreamPart(streamed);
  }
  assert.deepEqual(reported, []);
  await tick();
  assert.deepEqual(reported, ['first']);
  assert.deepEqual(record.effectIds, ['first']);
});
