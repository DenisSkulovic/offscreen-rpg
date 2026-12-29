import { QueryClient } from '@tanstack/react-query';
import type { StartState } from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { isPassingFailure, startPollDelay } from './start-poll';

/** A read of a start that was answered this often. */
function answered(data: StartState, answers: number) {
  const queries = new QueryClient();
  const queryKey = ['start'];
  for (let answer = 0; answer < answers; answer += 1) {
    queries.setQueryData(queryKey, data);
  }
  const state = queries.getQueryState<StartState>(queryKey);
  if (!state) {
    throw new Error('the start was not read');
  }
  return { state };
}

describe('the reading of a start', () => {
  it('STW-26 is followed at growing intervals up to a bound while it is being written', () => {
    const writing: StartState = { state: 'being_started', storyId: 'a' };
    expect(startPollDelay(answered(writing, 1))).toBe(1000);
    expect(startPollDelay(answered(writing, 9))).toBe(15_000);
  });

  it('STW-82 goes on after a passing failure only', () => {
    expect(isPassingFailure(new ApiError(503, 'unavailable'))).toBe(true);
    expect(isPassingFailure(new ApiError(404, 'not_found'))).toBe(false);
  });
});
