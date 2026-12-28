import { expect, test } from 'vitest';
import { isStatementTimeout } from './statement-timeout.rules.js';

const canceled = { code: '57014', severity: 'ERROR' };

test.each([
  { name: 'a canceled statement', error: canceled, timeout: true },
  { name: 'its wrapper', error: { cause: canceled }, timeout: true },
  {
    name: 'a code that the server did not give',
    error: { code: '57014' },
    timeout: false,
  },
  {
    name: 'SQLSTATE 40001',
    error: { code: '40001', severity: 'ERROR' },
    timeout: false,
  },
  { name: 'an error without a code', error: new Error('x'), timeout: false },
  { name: 'null', error: null, timeout: false },
  { name: 'a text', error: '57014', timeout: false },
])(
  'DC-78 whether $name is a statement timeout is $timeout',
  ({ error, timeout }) => {
    expect(isStatementTimeout(error)).toBe(timeout);
  },
);
