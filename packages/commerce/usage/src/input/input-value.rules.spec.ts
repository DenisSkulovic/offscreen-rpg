import { expect, test } from 'vitest';
import { text } from './input-value.rules.js';

test.each([
  { of: 'no byte', value: '', accepted: false },
  { of: '1 byte', value: 'a', accepted: true },
  { of: '4 bytes in 2 characters', value: 'éé', accepted: true },
  { of: '6 bytes in 3 characters', value: 'ééé', accepted: false },
  { of: 'a letter and NUL', value: 'a\0', accepted: false },
])(
  'USG-46 whether a text of $of is accepted within 4 bytes: $accepted',
  ({ value, accepted }) => {
    expect(text(4).safeParse(value).success).toBe(accepted);
  },
);

test.each([
  { bytes: 256, accepted: true },
  { bytes: 257, accepted: false },
])(
  'USG-46 whether a text of $bytes bytes is accepted where no bound is named: $accepted',
  ({ bytes, accepted }) => {
    expect(text().safeParse('a'.repeat(bytes)).success).toBe(accepted);
  },
);
