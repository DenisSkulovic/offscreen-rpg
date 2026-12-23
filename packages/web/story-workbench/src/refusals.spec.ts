import { ApiError } from '@offscreen/web-http';
import { describe, expect, it } from 'vitest';
import { isConcealed } from './refusals';

const refused = (status: number, code: string) => new ApiError(status, code);

describe('isConcealed', () => {
  it('SWB-2 only a not found answer conceals what was read', () => {
    expect(isConcealed(refused(404, 'not_found'))).toBe(true);
    for (const status of [401, 403, 409, 500, 503]) {
      expect(isConcealed(refused(status, 'x'))).toBe(false);
    }
    expect(isConcealed(new Error('404'))).toBe(false);
    expect(isConcealed(null)).toBe(false);
  });
});
