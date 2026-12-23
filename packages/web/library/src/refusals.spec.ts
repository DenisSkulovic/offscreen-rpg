import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { isUnavailable } from './refusals';

describe('what a failed read means', () => {
  it.each([400, 404])('LW-14 %s means not available', (status) => {
    expect(isUnavailable(new ApiError(status, 'refused'))).toBe(true);
  });

  it.each([0, 401, 403, 409, 429, 500, 503])(
    'LW-12 %s is not taken for not available',
    (status) => {
      expect(isUnavailable(new ApiError(status, 'refused'))).toBe(false);
    },
  );

  it('LW-12 only a failed API read can mean not available', () => {
    expect(isUnavailable({ status: 404 })).toBe(false);
    expect(isUnavailable(null)).toBe(false);
  });
});
