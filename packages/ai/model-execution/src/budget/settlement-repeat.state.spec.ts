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
    await vi.advanceTimersByTimeAsync(5_000);
    if (!(await next)) {
      return at;
    }
    at.push(Date.now());
    assert.ok(at.length < 50, 'the tries do not end');
    vi.setSystemTime(at.at(-1) ?? 0);
  }
}

describe('the tries of a settlement', () => {
  it('MEX-211 MEX-212 the waits grow to 5 s and the last try is made as the 45 s end', async () => {
    assert.deepEqual(
      await triesOf(repeatOf()),
      [
        500, 1_500, 3_500, 7_500, 12_500, 17_500, 22_500, 27_500, 32_500,
        37_500, 42_500, 45_000,
      ],
    );
  });

  it('MEX-211 past the deadline of the call they still go on for 5 s', async () => {
    assert.deepEqual(await triesOf(repeatOf(0)), [500, 1_500, 3_500, 5_000]);
  });

  it('MEX-214 an abort ends the wait at once, and one last try follows', async () => {
    const abort = new AbortController();
    const repeat = repeatOf(600_000, abort.signal);
    const waiting = repeat.waitForNextTry();
    abort.abort();
    assert.equal(await waiting, true);
    assert.equal(Date.now(), 0);
    assert.equal(await repeat.waitForNextTry(), false);
  });

  it('MEX-214 with the signal aborted before, one try follows without a wait', async () => {
    const abort = new AbortController();
    abort.abort();
    const repeat = repeatOf(600_000, abort.signal);
    assert.equal(await repeat.waitForNextTry(), true);
    assert.equal(await repeat.waitForNextTry(), false);
    assert.equal(vi.getTimerCount(), 0);
  });
});
