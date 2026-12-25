import { expect, test } from 'vitest';
import { isUuid } from './identifier.rules.js';

test.each([
  { id: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c', valid: true },
  { id: '3F2A9C1E-5B7D-4E8A-9C3B-1D2E3F4A5B6C', valid: true },
  { id: ' 3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c', valid: false },
  { id: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c0', valid: false },
  { id: '3f2a9c1e5b7d4e8a9c3b1d2e3f4a5b6c', valid: false },
])('DC-83 whether "$id" is an id is $valid', ({ id, valid }) => {
  expect(isUuid(id)).toBe(valid);
});
