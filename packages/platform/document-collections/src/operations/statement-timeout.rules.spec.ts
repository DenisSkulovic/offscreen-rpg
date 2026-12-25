import { expect, test } from 'vitest';
import { errorField, isStatementTimeout } from './statement-timeout.rules.js';

const canceled = { code: '57014' };

test.each([
  { name: 'a canceled statement', error: canceled, timeout: true },
  { name: 'its wrapper', error: { cause: canceled }, timeout: true },
  {
    name: 'its fourth wrapper',
    error: { cause: { cause: { cause: { cause: canceled } } } },
    timeout: true,
  },
  {
    name: 'its fifth wrapper',
    error: { cause: { cause: { cause: { cause: { cause: canceled } } } } },
    timeout: false,
  },
  { name: 'SQLSTATE 40001', error: { code: '40001' }, timeout: false },
  { name: 'an error without a code', error: new Error('x'), timeout: false },
  { name: 'null', error: null, timeout: false },
  { name: 'a text', error: '57014', timeout: false },
])(
  'DC-78 whether $name is a statement timeout is $timeout',
  ({ error, timeout }) => {
    expect(isStatementTimeout(error)).toBe(timeout);
  },
);

test.each([
  { name: 'an object', thrown: { code: 'x' }, field: 'code', value: 'x' },
  { name: 'a text', thrown: 'text', field: 'length', value: undefined },
  { name: 'null', thrown: null, field: 'code', value: undefined },
])(
  'DC-78 a field read from $name that was thrown is $value',
  ({ thrown, field, value }) => {
    expect(errorField(thrown, field)).toBe(value);
  },
);
