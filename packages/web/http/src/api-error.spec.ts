import { describe, expect, it } from 'vitest';
import {
  ApiError,
  isOwnerRefusal,
  isTransientFailure,
  retryTransientOnce,
} from './api-error';

describe('the error of a call', () => {
  it('WH-20 has a fixed message and only the status, code and problem it was given', () => {
    const bare = new ApiError(0, 'transport');
    expect(bare).toMatchObject({ name: 'ApiError', status: 0 });
    expect(bare.message).toBe('HTTP request failed');
    expect(bare).not.toHaveProperty('problem');
    const refused = new ApiError(409, 'busy', { retryAt: 'soon' });
    expect(refused.message).toBe('HTTP request failed');
    expect(refused.problem).toEqual({ retryAt: 'soon' });
  });
});

describe('owner refusal', () => {
  it('WH-23 anything that is not an error object is not an owner refusal', () => {
    expect(isOwnerRefusal(null)).toBe(false);
    expect(isOwnerRefusal('401')).toBe(false);
    expect(isOwnerRefusal(undefined)).toBe(false);
  });

  it('WH-23 classifies 401 and 409 web_owner_changed as owner refusals', () => {
    expect(isOwnerRefusal({ status: 401, code: 'x' })).toBe(true);
    expect(isOwnerRefusal({ status: 409, code: 'web_owner_changed' })).toBe(
      true,
    );
    expect(isOwnerRefusal({ status: 404, code: 'web_owner_changed' })).toBe(
      false,
    );
    expect(isOwnerRefusal(new ApiError(409, 'busy'))).toBe(false);
  });
});

describe('transient failure', () => {
  it.each([
    ['a lost connection', new ApiError(0, 'transport'), true],
    ['a deadline', new ApiError(0, 'timeout'), true],
    ['a server failure', new ApiError(503, 'unavailable'), true],
    ['a refusal whose body was lost', new ApiError(403, 'timeout'), false],
    ['a refusal', new ApiError(404, 'not_found'), false],
    ['a malformed server answer', new ApiError(502, 'invalid_problem'), false],
    ['an error that is not an answer', new Error('bug'), false],
  ])('WH-27 %s is transient: %s', (_name, error, transient) => {
    expect(isTransientFailure(error)).toBe(transient);
  });
});

describe('the retry of a safe read', () => {
  const lost = new ApiError(0, 'transport');

  it('WH-28 is granted after the first transient failure and never after a second', () => {
    expect(retryTransientOnce(0, lost)).toBe(true);
    expect(retryTransientOnce(1, lost)).toBe(false);
  });

  it('WH-28 is not granted after a failure that is not transient', () => {
    expect(retryTransientOnce(0, new ApiError(404, 'not_found'))).toBe(false);
    expect(retryTransientOnce(0, new Error('bug'))).toBe(false);
  });
});
