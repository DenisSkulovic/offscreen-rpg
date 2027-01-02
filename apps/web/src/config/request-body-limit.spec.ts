// @vitest-environment node
import { expect, test } from 'vitest';
import { REQUEST_BODY_LIMIT_BYTES } from './request-body-limit';

test('WEB-52 WEB-90 Web takes a body of at most 4 KiB', () => {
  expect(REQUEST_BODY_LIMIT_BYTES).toBe(4096);
});
