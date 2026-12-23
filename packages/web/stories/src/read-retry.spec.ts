import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { retryTransientOnce } from './read-retry';

describe('the retry of an ordinary read', () => {
  it.each([
    ['a lost connection', new ApiError(0, 'transport'), true],
    ['a server failure', new ApiError(503, 'unavailable'), true],
    ['a refusal', new ApiError(404, 'not_found'), false],
    ['a refusal cut off while read', new ApiError(409, 'transport'), false],
    ['an unreadable error body', new ApiError(503, 'invalid_problem'), false],
    ['a body the schema rejects', new Error('invalid'), false],
  ])('STW-5 decides about %s, and never twice', (...[, error, retried]) => {
    expect(retryTransientOnce(0, error)).toBe(retried);
    expect(retryTransientOnce(1, error)).toBe(false);
  });
});
