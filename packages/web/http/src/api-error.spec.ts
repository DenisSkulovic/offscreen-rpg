import { describe, expect, it } from 'vitest';
import { ApiError, isOwnerRefusal } from './api-error';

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
