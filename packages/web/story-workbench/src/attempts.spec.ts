import { describe, expect, it } from 'vitest';
import { attempt, id, LATEST, OLDER, step } from '../test/fixtures/evidence';
import { listAttempts, chosenAttempt, isSettled } from './attempts';

const all = listAttempts([
  step('one'),
  step('two', {
    stepId: id(101),
    attempts: [attempt(id(7), 'admitted', 'x')],
  }),
]);

describe('attempts', () => {
  it('SWB-6 lists every attempt oldest first with its step', () => {
    expect(all.map((a) => [a.step.stepId, a.attempt.attemptId])).toEqual([
      [id(100), OLDER],
      [id(100), LATEST],
      [id(101), id(7)],
    ]);
  });

  it('SWB-6 keeps the picked attempt, and follows the latest without a pick or with a foreign one', () => {
    expect(chosenAttempt(all, OLDER)?.attempt.attemptId).toBe(OLDER);
    expect(chosenAttempt(all, undefined)?.attempt.attemptId).toBe(id(7));
    expect(chosenAttempt(all, id(55))?.attempt.attemptId).toBe(id(7));
    expect(chosenAttempt([], undefined)).toBeUndefined();
  });

  it('SWB-9 only a published, failed or cancelled attempt is settled', () => {
    const settled = (state: string) => isSettled(attempt(LATEST, state, 'x'));
    expect(['published', 'failed', 'cancelled'].map(settled)).toEqual([
      true,
      true,
      true,
    ]);
    expect(['admitted', 'running', 'held'].map(settled)).toEqual([
      false,
      false,
      false,
    ]);
  });
});
