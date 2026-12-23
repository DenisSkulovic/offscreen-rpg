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
    ['maximum_changed', 409, 'maximumChanged'],
    ['not_retryable', 409, 'movedOn'],
    ['not_offered', 422, 'refused'],
    ['writing_unavailable', 503, 'writerUnavailable'],
    ['writing_paused', 503, 'writingPaused'],
  ])(
    'SPW-13 SPW-16 %s at %i was refused before admission and reads as %s',
    (code, status, notice) => {
      const error = new ApiError(status, code);
      expect(isDefinitive(error)).toBe(true);
      expect(refusalNotice(error)).toEqual({ code: notice });
    },
  );

  it.each([
    ['a published code at another status', new ApiError(500, 'out_of_date')],
    ['a code the API does not publish', new ApiError(409, 'odd')],
    ['a failure that is no refusal', new Error('boom')],
  ])('SPW-13 %s leaves the outcome unknown', (_name, error) => {
    expect(isDefinitive(error)).toBe(false);
  });

  it('SPW-7 carries the maximum the server sent with maximum_changed, and no other', () => {
    expect(
      refusalNotice(new ApiError(409, 'maximum_changed', { maximum: '20000' })),
    ).toEqual({ code: 'maximumChanged', maximum: '20000' });
    expect(refusalNotice(new ApiError(409, 'maximum_changed'))).toEqual({
      code: 'maximumChanged',
    });
    expect(
      refusalNotice(new ApiError(409, 'out_of_date', { maximum: '1' })),
    ).toEqual({ code: 'movedOn' });
  });

  it('SPW-24 only a 404 refuses the story', () => {
    expect(isStoryRefusal(new ApiError(404, 'not_found'))).toBe(true);
    expect(isStoryRefusal(new ApiError(503, 'not_found'))).toBe(false);
    expect(isStoryRefusal(new Error('404'))).toBe(false);
  });
});
