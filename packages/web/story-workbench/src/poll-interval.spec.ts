import { describe, expect, it } from 'vitest';
import { attempt, LATEST, steps } from '../test/fixtures/evidence';
import { pollInterval } from './poll-interval';

const running = steps('one', {
  attempts: [attempt(LATEST, 'admitted', 'x')],
});

describe('pollInterval', () => {
  it('SWB-9 reads every 2 s while the latest attempt runs and every 15 s otherwise', () => {
    expect(pollInterval(running, 0)).toBe(2_000);
    expect(pollInterval(steps('one'), 0)).toBe(15_000);
    expect(pollInterval([], 0)).toBe(15_000);
    expect(pollInterval(undefined, 0)).toBe(15_000);
  });

  it('SWB-9 backs off after failed reads, never past 30 s', () => {
    expect([1, 2, 3].map((n) => pollInterval(running, n))).toEqual([
      4_000, 8_000, 16_000,
    ]);
    expect(pollInterval(running, 9)).toBe(30_000);
    expect(pollInterval(steps('one'), 1)).toBe(30_000);
    expect(pollInterval(steps('one'), 2)).toBe(30_000);
  });
});
