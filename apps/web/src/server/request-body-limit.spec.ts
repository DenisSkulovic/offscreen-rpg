// @vitest-environment node
import { expect, test } from 'vitest';
import { refusalOfBody } from './request-body-limit';

test.each([
  { headers: {}, status: undefined },
  { headers: { 'content-length': '0' }, status: undefined },
  { headers: { 'content-length': '4096' }, status: undefined },
  { headers: { 'content-length': '4097' }, status: 413 },
  { headers: { 'transfer-encoding': 'chunked' }, status: 411 },
])('WEB-90 a request with $headers is refused with $status', (given) => {
  expect(refusalOfBody(given.headers)).toBe(given.status);
});
