import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { isDefinitive, isStoryRefusal, refusalNotice } from './refusals';

describe('refusals', () => {
  it.each([
    ['invalid_request', 400, 'refused'],
    ['allowance_used_up', 402, 'allowanceUsedUp'],
    ['not_found', 404, 'movedOn'],
    ['already_chosen', 409, 'movedOn'],
    ['out_of_date', 409, 'movedOn'],
    ['not_retryable', 409, 'movedOn'],
    ['not_offered', 422, 'refused'],
    ['mode_unavailable', 422, 'refused'],
    ['profile_unavailable', 422, 'refused'],
    ['inspection_unavailable', 422, 'refused'],
    ['writing_unavailable', 503, 'writerUnavailable'],
    ['writing_paused', 503, 'writingPaused'],
    ['steps_running', 409, 'stepsRunning'],
    ['pictures_running', 409, 'picturesRunning'],
  ])(
    'SPW-13 SPW-16 SPW-23 SPW-133 SPW-134 %s at %i was refused before admission and reads as %s',
    (code, status, notice) => {
      const error = new ApiError(status, code);
      expect(isDefinitive(error) && refusalNotice(error)).toBe(notice);
    },
  );

  it.each([
    ['a published code at another status', new ApiError(500, 'out_of_date')],
    ['a start that may exist', new ApiError(409, 'start_conflict')],
    ['a server failure', new ApiError(500, 'internal_error')],
    ['a lost answer', new ApiError(0, 'timeout')],
    ['a code the API does not publish', new ApiError(409, 'odd')],
    ['a failure that is no refusal', new Error('boom')],
  ])('SPW-13 SPW-75 %s leaves the outcome unknown', (_name, error) => {
    expect(isDefinitive(error)).toBe(false);
  });

  it('SPW-59 of a command sent again, not_found proves nothing, and another refusal does', () => {
    expect(isDefinitive(new ApiError(404, 'not_found'), true)).toBe(false);
    expect(isDefinitive(new ApiError(503, 'writing_paused'), true)).toBe(true);
  });

  it('SPW-24 SPW-63 only a 404 refuses the story', () => {
    expect(isStoryRefusal(new ApiError(404, 'not_found'))).toBe(true);
    expect(isStoryRefusal(new ApiError(503, 'not_found'))).toBe(false);
    expect(isStoryRefusal(new Error('404'))).toBe(false);
  });
});
