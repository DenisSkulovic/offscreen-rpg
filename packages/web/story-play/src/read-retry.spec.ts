import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { retryTransient } from './read-retry';

describe('the retry of an ordinary read', () => {
  it.each([
    ['a lost connection', 0, new ApiError(0, 'transport'), true],
    ['a server failure', 0, new ApiError(503, 'unavailable'), true],
    ['a second failure', 1, new ApiError(503, 'unavailable'), false],
    ['a refusal whose body was lost', 0, new ApiError(403, 'timeout'), false],
    [
      'a malformed server answer',
      0,
      new ApiError(502, 'invalid_problem'),
      false,
    ],
    ['an error that is not an answer', 0, new Error('bug'), false],
  ])(
    'SPW-24 %s after %s failures is retried: %s',
    (_name, failures, error, retried) => {
      expect(retryTransient(failures, error)).toBe(retried);
    },
  );
});
