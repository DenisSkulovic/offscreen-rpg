import { describe, expect, it } from 'vitest';
import { VITAL_NAMES } from './vitals';

describe('the vital names', () => {
  it('WEB-79 names the three Web Vitals a page reports', () => {
    expect(VITAL_NAMES).toEqual(['LCP', 'INP', 'CLS']);
  });
});
