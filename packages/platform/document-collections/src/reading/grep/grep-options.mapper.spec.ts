import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toScanOptions } from './grep-options.mapper.js';

const matcher = { matchBody: () => Promise.reject(new Error('unused')) };
const options = {
  pattern: 'a',
  path: '',
  caseSensitive: true,
  deadlineAt: 5,
  matcher,
};
const MiB = 1024 * 1024;

test('DC-90 a scan examines at most 64 MiB, in pages of 500 rows and 32 MiB, unless the caller asks for less', () => {
  assert.deepEqual(toScanOptions(options), {
    maxCountPerFile: undefined,
    maxTotalMatches: undefined,
    contextLines: undefined,
    maxScanBytes: 64 * MiB,
    pageSize: 500,
    pageMaxBytes: 32 * MiB,
    matcher,
    deadlineAt: 5,
    signal: undefined,
  });
  assert.equal(
    toScanOptions({ ...options, maxScanBytes: 65 * MiB }).maxScanBytes,
    64 * MiB,
  );
  assert.equal(toScanOptions({ ...options, maxScanBytes: 7 }).maxScanBytes, 7);
});

test('DC-54 the caller limits, deadline and signal reach the scan', () => {
  const { signal } = new AbortController();
  const scan = toScanOptions({
    ...options,
    maxCountPerFile: 1,
    maxTotalMatches: 2,
    contextLines: 3,
    pageSize: 4,
    pageMaxBytes: 5,
    signal,
  });
  assert.deepEqual(
    [
      scan.maxCountPerFile,
      scan.maxTotalMatches,
      scan.contextLines,
      scan.pageSize,
      scan.pageMaxBytes,
    ],
    [1, 2, 3, 4, 5],
  );
  assert.equal(scan.signal, signal);
});
