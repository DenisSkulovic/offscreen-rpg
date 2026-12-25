import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import {
  PreviewHandoffState,
  type PreviewHandoffOptions,
} from './preview-handoff.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const stalled = () => new Promise<never>(() => undefined);
const make = (
  publish: (chunk: string) => Promise<unknown>,
  extra: Partial<PreviewHandoffOptions<string>> = {},
) =>
  new PreviewHandoffState<string>({
    maxChunks: 3,
    maxBytes: 100,
    drainMs: 20,
    publish,
    ...extra,
  });
const recording = () => {
  const seen: string[] = [];
  return {
    seen,
    publish: (chunk: string) => Promise.resolve(seen.push(chunk)),
  };
};

test('MOD-32 MOD-83: offer is synchronous, returns void and delivers in order, also after the queue ran empty', async () => {
  const { seen, publish } = recording();
  const handoff = make(publish);
  assert.doesNotThrow(() => {
    handoff.offer('a', 1);
  });
  handoff.offer('b', 1);
  assert.deepEqual(seen, []);
  await tick();
  handoff.offer('c', 1);
  await tick();
  assert.deepEqual(seen, ['a', 'b', 'c']);
  assert.equal(handoff.state(), 'on');
});

test('MOD-32 MOD-83 MOD-84: a publisher that never resolves overflows the queue and turns preview off without blocking offer', async () => {
  const handoff = make(stalled);
  for (const chunk of ['a', 'b', 'c']) {
    handoff.offer(chunk, 1);
  }
  assert.equal(handoff.state(), 'on');
  handoff.offer('d', 1);
  assert.equal(handoff.state(), 'off');
  handoff.offer('e', 1);
  await tick();
});

test('MOD-32 MOD-84: the waiting bytes may reach the bound and not pass it, and published bytes leave it', async () => {
  const { seen, publish } = recording();
  const handoff = make(publish);
  handoff.offer('a', 60);
  handoff.offer('b', 40);
  assert.equal(handoff.state(), 'on');
  await tick();
  handoff.offer('c', 100);
  await tick();
  assert.deepEqual(seen, ['a', 'b', 'c']);
  handoff.offer('big', 101);
  assert.equal(handoff.state(), 'off');
});

test('MOD-32 MOD-84: a throw and a refusal each turn preview off and later offers are dropped', async () => {
  for (const answer of [
    () => Promise.reject(new Error('down')),
    () => Promise.resolve(false),
  ]) {
    const seen: string[] = [];
    const handoff = make((chunk) => {
      seen.push(chunk);
      return answer();
    });
    handoff.offer('a', 1);
    handoff.offer('b', 1);
    await tick();
    handoff.offer('c', 1);
    await tick();
    assert.deepEqual([handoff.state(), seen], ['off', ['a']]);
  }
});

test('MOD-32 MOD-87: drain waits for at most drainMs, drops what remains and never rejects', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  let release = (): void => undefined;
  const seen: string[] = [];
  const handoff = make((chunk) => {
    seen.push(chunk);
    return new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  handoff.offer('a', 1);
  handoff.offer('b', 1);
  let drained = false;
  const draining = handoff.drain().then(() => {
    drained = true;
  });
  await tick();
  vi.advanceTimersByTime(19);
  await tick();
  assert.equal(drained, false);
  vi.advanceTimersByTime(1);
  await draining;
  assert.equal(handoff.state(), 'off');
  release();
  await tick();
  assert.deepEqual(seen, ['a']);
});

test('MOD-32: a drain that finishes first ends its timer', async () => {
  const ended: boolean[] = [];
  const handoff = make(recording().publish, {
    sleep: (ms, signal) =>
      new Promise((resolve) => {
        assert.equal(ms, 20);
        signal.addEventListener('abort', () => {
          ended.push(true);
          resolve(false);
        });
      }),
  });
  handoff.offer('a', 1);
  await handoff.drain();
  assert.deepEqual(ended, [true]);
});

test('MOD-32: invalid options are refused', () => {
  for (const bad of [
    { maxChunks: 0 },
    { maxChunks: 1.5 },
    { maxBytes: 0 },
    { maxBytes: 1.5 },
    { drainMs: 0 },
    { drainMs: Number.NaN },
    { drainMs: Infinity },
  ]) {
    assert.throws(
      () => make(stalled, bad),
      RangeError,
      JSON.stringify(Object.keys(bad)),
    );
  }
});
