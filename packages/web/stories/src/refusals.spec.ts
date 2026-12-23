import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { isPreAdmissionRefusal, refusedOutcome } from './refusals';

describe('what a failure means', () => {
  it('STW-21 a code on another status is not a refusal made before admission', () => {
    expect(isPreAdmissionRefusal(new ApiError(402, 'allowance_used_up'))).toBe(
      true,
    );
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
