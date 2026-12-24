import { describe, expect, it } from 'vitest';
import { ApiError } from '@offscreen/web-http';
import { isUnavailable, refusalText } from './refusals';

describe('refusalText', () => {
  it('BLW-4 each refusal the API names has its own message', () => {
    expect(refusalText(new ApiError(409, 'already_subscribed'))).toBe(
      'You already have a membership.',
    );
    expect(refusalText(new ApiError(409, 'no_customer'))).toBe(
      'There is no membership to manage yet.',
    );
    expect(refusalText(new ApiError(503, 'retry_later'))).toBe(
      'The payment service did not answer. Try again in a moment.',
    );
  });

  it('BLW-4 any other failure is an answer that is not known, and says that nothing is paid yet', () => {
    const unknown =
      'We got no clear answer, so we do not know whether the payment page was opened. Nothing is paid until you confirm it there, so you can try again.';
    expect(refusalText(new ApiError(0, 'transport'))).toBe(unknown);
    expect(refusalText(new ApiError(0, 'timeout'))).toBe(unknown);
    expect(refusalText(new TypeError('boom'))).toBe(unknown);
  });
});

describe('isUnavailable', () => {
  it('BLW-3 only the answer that billing is not configured, not a failure', () => {
    expect(isUnavailable(new ApiError(404, 'not_available'))).toBe(true);
    expect(isUnavailable(new ApiError(503, 'unavailable'))).toBe(false);
    expect(isUnavailable(new ApiError(0, 'transport'))).toBe(false);
  });
});
