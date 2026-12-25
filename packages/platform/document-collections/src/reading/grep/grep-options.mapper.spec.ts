import { expect, test } from 'vitest';
import { toScanOptions } from './grep-options.mapper.js';

const matcher = { matchBody: () => Promise.reject(new Error('unused')) };
const options = {
  pattern: 'a',
  path: '',
  caseSensitive: true,
  deadlineAt: 5,
  matcher,
};

test('DC-90 a scan examines at most 64 MiB, in pages of 500 rows and 32 MiB', () => {
  expect(toScanOptions(options)).toStrictEqual({
    maxCountPerFile: undefined,
    maxTotalMatches: undefined,
    contextLines: undefined,
    maxScanBytes: 67_108_864,
    pageSize: 500,
    pageMaxBytes: 33_554_432,
    matcher,
    deadlineAt: 5,
    signal: undefined,
  });
});

test.each([
  { asked: 7, held: 7 },
  { asked: 67_108_865, held: 67_108_864 },
])(
  'DC-90 a scan asked for $asked bytes examines at most $held',
  ({ asked, held }) => {
    const { maxScanBytes } = toScanOptions({ ...options, maxScanBytes: asked });

    expect(maxScanBytes).toBe(held);
  },
);

test('DC-54 DC-137 the limits, the deadline and the signal of the caller reach the scan', () => {
  const { signal } = new AbortController();
  const asked = {
    maxCountPerFile: 1,
    maxTotalMatches: 2,
    contextLines: 3,
    pageSize: 4,
    pageMaxBytes: 5,
    maxScanBytes: 6,
    signal,
  };

  const scan = toScanOptions({ ...options, ...asked });

  expect(scan).toStrictEqual({ ...asked, matcher, deadlineAt: 5 });
});
