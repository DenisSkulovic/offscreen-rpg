import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { isPreAdmissionRefusal, refusedOutcome } from './refusals';

describe('what a failure means', () => {
  it.each([
    ['invalid_request', 400],
    ['allowance_used_up', 402],
    ['not_found', 404],
    ['maximum_changed', 409],
    ['not_retryable', 409],
    ['profile_unavailable', 422],
    ['mode_unavailable', 422],
    ['inspection_unavailable', 422],
    ['not_offered', 422],
    ['already_chosen', 409],
    ['out_of_date', 409],
    ['writing_unavailable', 503],
    ['writing_paused', 503],
  ])('STW-21 %s at %i was refused before admission', (code, status) => {
    expect(isPreAdmissionRefusal(new ApiError(status, code))).toBe(true);
  });

  it.each([
    [
      'a published code at another status',
      new ApiError(500, 'allowance_used_up'),
    ],
    ['a start that may exist', new ApiError(409, 'start_conflict')],
    ['a server failure', new ApiError(500, 'internal_error')],
    ['a lost answer', new ApiError(0, 'timeout')],
    ['a failure that is no refusal', new Error('x')],
  ])('STW-21 %s does not prove that nothing was started', (_name, error) => {
    expect(isPreAdmissionRefusal(error)).toBe(false);
  });

  it('STW-21 STW-34 a refusal carries its code, and a maximum only where the server reports one', () => {
    const outcomeOf = (error: ApiError) =>
      isPreAdmissionRefusal(error) && refusedOutcome(error);
    expect(
      outcomeOf(new ApiError(409, 'maximum_changed', { maximum: '2000000' })),
    ).toEqual({
      refused: 'maximum_changed',
      maximum: '2000000',
    });
    expect(outcomeOf(new ApiError(503, 'writing_paused'))).toEqual({
      refused: 'writing_paused',
    });
  });
});
