// Specification tests of when a step must stop, on virtual time (MOD-16, MOD-30).
import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import type { NativeResult } from './step-result.types.js';
import { StepCutoffState } from './step-cutoff.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const result: NativeResult = {
  kind: 'error',
  transient: false,
  quantity: { state: 'absent' },
  cost: { state: 'absent' },
  cleanup: 'confirmed',
};
const hanging = () => new Promise<typeof result>(() => undefined);

function virtualTime() {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date'],
    now: 1_000_000,
  });
  onTestFinished(() => void vi.useRealTimers());
  return async (ms: number) => {
    await tick();
    vi.advanceTimersByTime(ms);
    await tick();
  };
}
const watch = <T>(promise: Promise<T>) => {
  const seen: T[] = [];
  promise.then(
    (value) => seen.push(value),
    () => undefined,
  );
  return seen;
};

test('MOD-16 MOD-56: the step stops at its deadline and not before', async () => {
  const advance = virtualTime();
  const cutoff = new StepCutoffState(new AbortController().signal, 1_005_000);
  await advance(4_999);
  assert.equal(cutoff.stop.aborted, false);
  assert.equal(cutoff.causeNow(), undefined);
  await advance(1);
  assert.equal(cutoff.stop.aborted, true);
  assert.equal(cutoff.causeNow(), 'deadline-exhausted');
});

test('MOD-16: the clock past the deadline is its cause though the timer has not run, and a caller abort wins', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });
  onTestFinished(() => void vi.useRealTimers());
  const caller = new AbortController();
  const cutoff = new StepCutoffState(caller.signal, 1_000_010);
  vi.advanceTimersByTime(10);
  assert.equal(cutoff.causeNow(), 'deadline-exhausted');
  caller.abort();
  assert.equal(cutoff.stop.aborted, true);
  assert.equal(cutoff.causeNow(), 'caller-abort');
  cutoff.clear();
});

test('MOD-16: a cleared cutoff no longer expires', async () => {
  const advance = virtualTime();
  const cutoff = new StepCutoffState(new AbortController().signal, 1_000_010);
  cutoff.clear();
  await advance(10);
  assert.equal(cutoff.stop.aborted, false);
});

test('MOD-18: a call that ends is its result, or threw', async () => {
  const cutoff = new StepCutoffState(
    new AbortController().signal,
    Date.now() + 10_000,
  );
  assert.deepEqual(await cutoff.waitFor(Promise.resolve(result), 1), {
    threw: false,
    native: result,
  });
  assert.deepEqual(await cutoff.waitFor(Promise.reject(new Error('x')), 1), {
    threw: true,
  });
  cutoff.clear();
});

test('MOD-30: a call that ignores the stop is hung exactly at the cleanup bound, whether stopped before or during the wait', async () => {
  const advance = virtualTime();
  for (const early of [true, false]) {
    const caller = new AbortController();
    const cutoff = new StepCutoffState(caller.signal, Date.now() + 100_000);
    if (early) {
      caller.abort();
    }
    const seen = watch(cutoff.waitFor(hanging(), 2_000));
    if (!early) {
      await advance(5_000);
      assert.deepEqual(seen, []);
      caller.abort();
    }
    await advance(1_999);
    assert.deepEqual(seen, []);
    await advance(1);
    assert.deepEqual(seen, ['hung']);
    cutoff.clear();
  }
});

test('MOD-30: a stopped call that ends within the bound keeps its result', async () => {
  const advance = virtualTime();
  const caller = new AbortController();
  const cutoff = new StepCutoffState(caller.signal, Date.now() + 100_000);
  let end = (): void => undefined;
  const work = new Promise<typeof result>((resolve) => {
    end = () => {
      resolve(result);
    };
  });
  caller.abort();
  const seen = watch(cutoff.waitFor(work, 2_000));
  await advance(1_999);
  end();
  await tick();
  assert.deepEqual(seen, [{ threw: false, native: result }]);
  cutoff.clear();
});
