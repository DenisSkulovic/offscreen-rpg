import assert from 'node:assert/strict';
import test from 'node:test';

import { PreviewHandoff } from '../../dist/execution/step/preview-handoff.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const make = (publish, extra = {}) =>
  new PreviewHandoff({
    maxChunks: 3,
    maxBytes: 100,
    drainMs: 20,
    publish,
    ...extra,
  });

test('offer is synchronous, returns void and delivers in order', async () => {
  const seen = [];
  const handoff = make(async (chunk) => void seen.push(chunk));
  assert.equal(handoff.offer('a', 1), undefined);
  handoff.offer('b', 1);
  assert.deepEqual(seen, []);
  await handoff.drain();
  assert.deepEqual(seen, ['a', 'b']);
});

test('a publisher that never resolves overflows the queue and turns preview off without blocking offer', async () => {
  const handoff = make(() => new Promise(() => undefined));
  for (const chunk of ['a', 'b', 'c', 'd', 'e']) handoff.offer(chunk, 1);
  assert.equal(handoff.state(), 'off');
  handoff.offer('f', 1);
  await tick();
});

test('a byte overflow, a throw and a refusal each turn preview off and later offers are dropped', async () => {
  const bytes = make(async () => undefined);
  bytes.offer('big', 101);
  assert.equal(bytes.state(), 'off');

  const seen = [];
  const throws = make(async (chunk) => {
    seen.push(chunk);
    throw new Error('down');
  });
  throws.offer('a', 1);
  await tick();
  throws.offer('b', 1);
  await tick();
  assert.deepEqual([throws.state(), seen], ['off', ['a']]);

  const refuseSeen = [];
  const refuses = make(async (chunk) => {
    refuseSeen.push(chunk);
    return false;
  });
  refuses.offer('a', 1);
  refuses.offer('b', 1);
  await tick();
  assert.deepEqual([refuses.state(), refuseSeen], ['off', ['a']]);
});

test('drain is bounded by drainMs and never rejects', async () => {
  const handoff = make(() => new Promise(() => undefined));
  handoff.offer('a', 1);
  const started = Date.now();
  await handoff.drain();
  assert.ok(Date.now() - started < 1_000);
  assert.equal(handoff.state(), 'off');
});

test('invalid options are refused', () => {
  assert.throws(
    () => make(async () => undefined, { maxChunks: 0 }),
    RangeError,
  );
  assert.throws(
    () => make(async () => undefined, { drainMs: Number.NaN }),
    RangeError,
  );
});
