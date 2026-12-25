import { setImmediate } from 'node:timers/promises';
import { expect, onTestFinished, test, vi } from 'vitest';
import { StepCutoffState } from './step-cutoff.state.js';
import type { NativeResult } from './step-result.types.js';

const NOW = 1_000_000;
const CLEANUP_MS = 2000;
const RESULT: NativeResult = {
  kind: 'error',
  transient: false,
  quantity: { state: 'absent' },
  cost: { state: 'absent' },
  cleanup: 'confirmed',
};

/** A cutoff `deadlineMs` ahead on virtual time; `watch` collects how a wait ends. */
function setup(deadlineMs = 100_000) {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date'],
    now: NOW,
  });
  const caller = new AbortController();
  const stepCutoffState = new StepCutoffState(
    caller.signal,
    NOW + deadlineMs,
    () => new Date(vi.getMockedSystemTime() ?? NOW),
  );
  onTestFinished(() => {
    stepCutoffState.clear();
  });
  return {
    stepCutoffState,
    caller,
    advance: async (ms: number) => {
      await setImmediate();
      vi.advanceTimersByTime(ms);
      await setImmediate();
    },
    watch: (work: Promise<NativeResult>) => {
      const ends: unknown[] = [];
      stepCutoffState.waitFor(work, CLEANUP_MS).then(
        (end) => ends.push(end),
        (error: unknown) => ends.push(error),
      );
      return ends;
    },
  };
}

function makeHanging(): Promise<NativeResult> {
  return new Promise(() => undefined);
}

test('MOD-56 a step does not stop before its deadline', async () => {
  const { stepCutoffState, advance } = setup(5000);

  await advance(4999);

  expect(stepCutoffState.stop.aborted).toBe(false);
  expect(stepCutoffState.causeNow()).toBeUndefined();
});

test('MOD-56 a step stops at its deadline', async () => {
  const { stepCutoffState, advance } = setup(5000);

  await advance(5000);

  expect(stepCutoffState.stop.aborted).toBe(true);
  expect(stepCutoffState.causeNow()).toBe('deadline_exhausted');
});

test('MOD-56 a deadline that the clock has passed counts before its timer has run', () => {
  const { stepCutoffState } = setup(10);

  vi.setSystemTime(NOW + 10);

  expect(stepCutoffState.stop.aborted).toBe(false);
  expect(stepCutoffState.causeNow()).toBe('deadline_exhausted');
});

test("MOD-16 a step stops at the caller's abort", () => {
  const { stepCutoffState, caller } = setup();

  caller.abort();

  expect(stepCutoffState.stop.aborted).toBe(true);
  expect(stepCutoffState.causeNow()).toBe('caller_abort');
});

test('MOD-112 the abort is the cause also when the deadline passed first', async () => {
  const { stepCutoffState, caller, advance } = setup(10);
  await advance(10);

  caller.abort();

  expect(stepCutoffState.causeNow()).toBe('caller_abort');
});

test('MOD-56 a cleared cutoff no longer stops at the deadline', async () => {
  const { stepCutoffState, advance } = setup(10);

  stepCutoffState.clear();
  await advance(10);

  expect(stepCutoffState.stop.aborted).toBe(false);
});

test('MOD-30 a call that ends by itself is its result', async () => {
  const { stepCutoffState } = setup();

  const end = await stepCutoffState.waitFor(Promise.resolve(RESULT), 1);

  expect(end).toStrictEqual({ threw: false, native: RESULT });
});

test('MOD-115 a call that rejects threw', async () => {
  const { stepCutoffState } = setup();

  const end = await stepCutoffState.waitFor(
    Promise.reject(new Error('no answer')),
    1,
  );

  expect(end).toStrictEqual({ threw: true });
});

test('MOD-30 a call that nothing stopped is waited for', async () => {
  const { advance, watch } = setup();

  const ends = watch(makeHanging());
  await advance(5000);

  expect(ends).toStrictEqual([]);
});

test.each([
  { waitedMs: 1999, ends: [] },
  { waitedMs: 2000, ends: ['hung'] },
])(
  'MOD-30 a call stopped before the wait has ended as $ends after $waitedMs ms of a bound of 2000',
  async ({ waitedMs, ends }) => {
    const { caller, advance, watch } = setup();
    caller.abort();

    const seen = watch(makeHanging());
    await advance(waitedMs);

    expect(seen).toStrictEqual(ends);
  },
);

test.each([
  { waitedMs: 1999, ends: [] },
  { waitedMs: 2000, ends: ['hung'] },
])(
  'MOD-30 a call stopped during the wait has ended as $ends after $waitedMs ms of a bound of 2000',
  async ({ waitedMs, ends }) => {
    const { caller, advance, watch } = setup();
    const seen = watch(makeHanging());
    await advance(5000);

    caller.abort();
    await advance(waitedMs);

    expect(seen).toStrictEqual(ends);
  },
);

test('MOD-30 a stopped call that ends within the bound keeps its result', async () => {
  const { caller, advance, watch } = setup();
  let end = (): void => undefined;
  const work = new Promise<NativeResult>((resolve) => {
    end = () => {
      resolve(RESULT);
    };
  });
  caller.abort();

  const seen = watch(work);
  await advance(1999);
  end();
  await setImmediate();

  expect(seen).toStrictEqual([{ threw: false, native: RESULT }]);
});
