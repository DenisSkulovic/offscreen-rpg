import { expect, test } from 'vitest';
import { isTitleWithinBounds } from './title.rules.js';

test.each([
  { name: 'no character', title: '', within: false },
  { name: '1 letter', title: 'a', within: true },
  { name: '200 letters', title: 'a'.repeat(200), within: true },
  { name: '201 letters', title: 'a'.repeat(201), within: false },
  { name: '200 emoji', title: '😀'.repeat(200), within: true },
  { name: '201 emoji', title: '😀'.repeat(201), within: false },
])(
  'DC-2 DC-86 whether a title of $name is within its bounds is $within',
  ({ title, within }) => {
    expect(isTitleWithinBounds(title)).toBe(within);
  },
);
