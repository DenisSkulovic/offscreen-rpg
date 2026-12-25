import { expect, test } from 'vitest';
import { choosePinMode } from './pin-mode.rules.js';

const MiB = 1024 * 1024;

function makeTexts(count: number, bytes: number): { byte_length: number }[] {
  return Array.from({ length: count }, () => ({ byte_length: bytes }));
}

test.each([
  { name: 'nothing', texts: [], mode: 'eager' },
  { name: '500 bodies', texts: makeTexts(500, 1), mode: 'eager' },
  { name: '64 MiB', texts: makeTexts(8, 8 * MiB), mode: 'eager' },
  { name: '501 bodies', texts: makeTexts(501, 1), mode: 'on-demand' },
  {
    name: '64 MiB and one byte',
    texts: [...makeTexts(8, 8 * MiB), ...makeTexts(1, 1)],
    mode: 'on-demand',
  },
])(
  'DC-89 DC-121 an edition with $name left to index is pinned $mode',
  ({ texts, mode }) => {
    expect(choosePinMode(texts)).toBe(mode);
  },
);
