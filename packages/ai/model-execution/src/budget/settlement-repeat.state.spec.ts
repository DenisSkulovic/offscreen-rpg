// Specification: the tries of one settlement, under a controlled clock (MEX-211, MEX-212, MEX-214).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { SettlementRepeatState } from './settlement-repeat.state.js';

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const repeatOf = (
  deadline = 600_000,
  signal: AbortSignal = new AbortController().signal,
) => new SettlementRepeatState(() => new Date(), deadline, signal);

/** When each try after a failure is allowed, until none is. */
async function triesOf(repeat: SettlementRepeatState): Promise<number[]> {
  const at: number[] = [];
  for (;;) {
    const next = repeat.waitForNextTry();
    await vi.advanceTimersToNextTimerAsync();
    if (!(await next)) {
      return at;
    }
    at.push(Date.now());
    assert.ok(at.length < 50, 'the tries do not end');
  }
}

/** What the next `times` asks answer, none of them waiting. */
async function allowed(
  repeat: SettlementRepeatState,
  times: number,
): Promise<boolean[]> {
  const answers: boolean[] = [];
  for (let asked = 0; asked < times; asked += 1) {
    answers.push(await repeat.waitForNextTry());
  }
  return answers;
}

describe('the tries of a settlement', () => {
  it('MEX-211 MEX-212 the waits grow to 5 s and the last try is made as the 60 s end', async () => {
    assert.deepEqual(
      await triesOf(repeatOf()),
      [
        500, 1_500, 3_500, 7_500, 12_500, 17_500, 22_500, 27_500, 32_500,
        37_500, 42_500, 47_500, 52_500, 57_500, 60_000,
      ],
    );
  });

  it('MEX-211 past the deadline of the call they still go on for 5 s', async () => {
    assert.deepEqual(await triesOf(repeatOf(0)), [500, 1_500, 3_500, 5_000]);
  });

  it('MEX-214 an abort ends the wait at once, and the tries up to five follow without one', async () => {
    const abort = new AbortController();
    const repeat = repeatOf(600_000, abort.signal);
    const waiting = repeat.waitForNextTry();
    abort.abort();
    assert.equal(await waiting, true);
    assert.deepEqual(await allowed(repeat, 4), [true, true, true, false]);
    assert.equal(Date.now(), 0);
    assert.equal(vi.getTimerCount(), 0);
  });

  it('MEX-214 an abort after many tries is followed by one more', async () => {
    const abort = new AbortController();
    const repeat = repeatOf(600_000, abort.signal);
    for (let waited = 0; waited < 6; waited += 1) {
      const next = repeat.waitForNextTry();
      await vi.advanceTimersToNextTimerAsync();
      await next;
    }
    abort.abort();
    assert.deepEqual(await allowed(repeat, 2), [true, false]);
  });
});
