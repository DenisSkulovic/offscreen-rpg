import { expect, test } from 'vitest';
import { z } from 'zod';
import { mode, operatorRecord, uuid } from './input-value.schema.js';

test.each([
  { of: '256 bytes and 1,024', operator: 256, reason: 1024, accepted: true },
  { of: '257 bytes and 3', operator: 257, reason: 3, accepted: false },
  { of: '8 bytes and 1,025', operator: 8, reason: 1025, accepted: false },
  { of: '8 bytes and none', operator: 8, reason: 0, accepted: false },
  { of: 'no byte and 3', operator: 0, reason: 3, accepted: false },
])(
  'USG-263 whether an operator and a reason of $of are accepted: $accepted',
  ({ operator, reason, accepted }) => {
    const record = {
      operatorId: 'o'.repeat(operator),
      reason: 'r'.repeat(reason),
    };

    const parsed = z.strictObject(operatorRecord).safeParse(record);

    expect(parsed.success).toBe(accepted);
  },
);

test.each([
  { value: '00000000-0000-4000-8000-000000000001', accepted: true },
  { value: 'account-1', accepted: false },
])(
  'USG-46 whether $value is accepted as an identity: $accepted',
  ({ value, accepted }) => {
    expect(uuid.safeParse(value).success).toBe(accepted);
  },
);

test.each([
  { value: 'scripted', accepted: true },
  { value: 'live', accepted: true },
  { value: 'test', accepted: false },
])(
  'USG-3 whether $value is accepted as a mode: $accepted',
  ({ value, accepted }) => {
    expect(mode.safeParse(value).success).toBe(accepted);
  },
);
