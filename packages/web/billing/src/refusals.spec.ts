import { describe, expect, it } from 'vitest';
import { ApiError } from '@offscreen/web-http';
import { refusalText } from './refusals';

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

  it('BLW-4 any other failure is told without claiming what happened', () => {
    const unknown = 'Something went wrong. Try again.';
    expect(refusalText(new ApiError(0, 'transport'))).toBe(unknown);
    expect(refusalText(new ApiError(0, 'timeout'))).toBe(unknown);
    expect(refusalText(new TypeError('boom'))).toBe(unknown);
  });
});
