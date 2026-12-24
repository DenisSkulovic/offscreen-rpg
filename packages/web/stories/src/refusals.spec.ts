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
    ['writing_unavailable', 503],
    ['writing_paused', 503],
  ])('STW-21 %s at %i was refused before admission', (code, status) => {
    expect(isPreAdmissionRefusal(new ApiError(status, code))).toBe(true);
  });

  it('STW-21 a code on another status is not a refusal made before admission', () => {
    expect(isPreAdmissionRefusal(new ApiError(500, 'allowance_used_up'))).toBe(
      false,
    );
    expect(isPreAdmissionRefusal(new ApiError(409, 'start_conflict'))).toBe(
      false,
    );
    expect(isPreAdmissionRefusal(new Error('x'))).toBe(false);
  });

  it('STW-21 STW-34 a refusal carries its code, and a maximum only where the server reports one', () => {
    const changed = new ApiError(409, 'maximum_changed', {
      maximum: '2000000',
    });
    expect(refusedOutcome(changed)).toEqual({
      refused: 'maximum_changed',
      maximum: '2000000',
    });
    expect(refusedOutcome(new ApiError(503, 'writing_paused'))).toEqual({
      refused: 'writing_paused',
    });
  });
});
