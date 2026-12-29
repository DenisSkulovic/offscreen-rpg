import { expect, test } from 'vitest';

import { toFailureCode } from './failure-code.rules.js';

test.each([
  {
    failure: 'a refused statement',
    error: Object.assign(new Error('ada@example.com'), {
      code: '42501',
      severity: 'ERROR',
    }),
    code: '42501',
  },
  {
    failure: 'anything else',
    error: new Error('ada@example.com'),
    code: 'unknown',
  },
])('AN-84 AN-108 $failure is said as $code alone', ({ error, code }) => {
  expect(toFailureCode(error)).toBe(code);
});
