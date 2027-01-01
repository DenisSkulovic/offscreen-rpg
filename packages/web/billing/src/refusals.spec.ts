import { describe, expect, it } from 'vitest';
import { ApiError } from '@offscreen/web-http';
import { isBeingEnded, isUnavailable, refusalText } from './refusals';

describe('refusalText', () => {
  it.each([
    ['already_subscribed', 'You already have a membership.'],
    ['no_customer', 'There is no membership to manage yet.'],
    [
      'membership_ending',
      'Your earlier membership is still being ended. You can subscribe again in a few minutes.',
    ],
    [
      'retry_later',
      'The payment service did not answer. Try again in a moment.',
    ],
    [
      'billing_failed',
      'The payment service refused to open its page. Try again later.',
    ],
  ])('BLW-22 the refusal %s has its own words', (code, text) => {
    expect(refusalText('checkout', new ApiError(409, code))).toBe(text);
  });

  it.each([
    [
      'checkout',
      'We got no clear answer, so we do not know whether a checkout was started. Starting one charges nothing by itself.',
    ],
    [
      'portal',
      'We got no clear answer, so the page that manages your membership did not open. Opening it changes nothing. You can try again.',
    ],
  ] as const)(
    'BLW-22 BLW-23 an answer that is not known says of %s only what is always true',
    (page, text) => {
      expect(refusalText(page, new ApiError(0, 'timeout'))).toBe(text);
      expect(refusalText(page, new TypeError('boom'))).toBe(text);
    },
  );
});

describe('isUnavailable', () => {
  it('BLW-15 only the answer that billing is not configured, not a failure', () => {
    expect(isUnavailable(new ApiError(404, 'not_available'))).toBe(true);
    expect(isUnavailable(new ApiError(503, 'unavailable'))).toBe(false);
    expect(isUnavailable(new ApiError(0, 'transport'))).toBe(false);
  });
});

describe('isBeingEnded', () => {
  it('BLW-37 only the refusal of a membership being ended', () => {
    expect(isBeingEnded(new ApiError(409, 'membership_ending'))).toBe(true);
    expect(isBeingEnded(new ApiError(503, 'retry_later'))).toBe(false);
    expect(isBeingEnded(new TypeError('boom'))).toBe(false);
  });
});
