import { expect, test } from 'vitest';
import { isSerializationFailure } from './serialization.rules.js';

test.each([
  { name: 'SQLSTATE 40001', error: { code: '40001' }, failure: true },
  {
    name: 'an error caused by SQLSTATE 40001',
    error: { cause: { code: '40001' } },
    failure: true,
  },
  { name: 'SQLSTATE 23505', error: { code: '23505' }, failure: false },
  {
    name: 'an error caused by SQLSTATE 57014',
    error: { cause: { code: '57014' } },
    failure: false,
  },
  {
    name: 'an error with an empty cause',
    error: { cause: null, code: '23505' },
    failure: false,
  },
  { name: 'an error without a code', error: new Error('x'), failure: false },
  { name: 'a text', error: '40001', failure: false },
  { name: 'null', error: null, failure: false },
  { name: 'undefined', error: undefined, failure: false },
])(
  'DC-77 whether $name is a serialization failure is $failure',
  ({ error, failure }) => {
    expect(isSerializationFailure(error)).toBe(failure);
  },
);
