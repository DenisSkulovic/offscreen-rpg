import { expect, test } from 'vitest';
import { buildTextSchema } from './field.rules.js';

test.each([
  { name: 'one character', value: 'a', accepted: true },
  { name: 'its maximum of letters', value: 'abc', accepted: true },
  { name: 'its maximum of emoji', value: '😀😀😀', accepted: true },
  { name: 'nothing', value: '', accepted: false },
  { name: 'one letter more', value: 'abcd', accepted: false },
  { name: 'one emoji more', value: '😀😀😀😀', accepted: false },
  { name: 'NUL', value: 'a\0', accepted: false },
])(
  'DC-86 whether a field of at most 3 characters accepts $name is $accepted',
  ({ value, accepted }) => {
    expect(buildTextSchema(3).safeParse(value).success).toBe(accepted);
  },
);

// (not built)
test.todo(
  'DC-165 a title, label or media type with half a character, or an account id with NUL, is refused',
);
