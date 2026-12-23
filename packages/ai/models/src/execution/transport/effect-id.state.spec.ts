import assert from 'node:assert/strict';
import test from 'node:test';
import { EffectIdPort } from './effect-id.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

function port() {
  const ids: string[] = [];
  return { ids, state: new EffectIdPort((id) => void ids.push(id)) };
}

test('MOD-20: an id reaches the port off the reporting path', async () => {
  const { ids, state } = port();
  state.report('gen-1');
  assert.deepEqual(ids, []);
  await tick();
  assert.deepEqual(ids, ['gen-1']);
});

test('MOD-20: a throwing, rejecting or missing port never reaches the caller', async () => {
  for (const failing of [
    () => {
      throw new Error('boom');
    },
    () => Promise.reject(new Error('boom')),
    undefined,
  ]) {
    assert.doesNotThrow(() => {
      new EffectIdPort(failing).report('g');
    });
  }
  // A thrown or unhandled failure would fail the file here.
  await tick();
});

test('MOD-20: the first non-empty response id of the stream is reported, once', async () => {
  const { ids, state } = port();
  for (const streamed of [
    { type: 'text-start', id: 'text' },
    { type: 'response-metadata' },
    { type: 'response-metadata', id: '' },
    { type: 'response-metadata', id: 7 },
    { type: 'response-metadata', id: 'first' },
    { type: 'response-metadata', id: 'second' },
  ]) {
    state.reportFromStream(streamed);
  }
  await tick();
  assert.deepEqual(ids, ['first']);
});
