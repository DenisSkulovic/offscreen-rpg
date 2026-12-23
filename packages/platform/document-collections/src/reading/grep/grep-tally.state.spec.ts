import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrepTally } from './grep-tally.state.js';
import type { ScanOptions } from './grep.types.js';

const scan = (over: Partial<ScanOptions> = {}): ScanOptions => ({
  maxScanBytes: 10,
  pageSize: 1,
  pageMaxBytes: 1,
  matcher: { matchBody: () => Promise.reject(new Error('unused')) },
  deadlineAt: 0,
  ...over,
});
const row = {
  documentId: 'd',
  versionId: 'v',
  path: 'p',
  text: 'x',
  utf8Bytes: 6,
};
const match = { line: 1, column: 0, text: 'x' };

test('DC-90 a body is admitted up to exactly the scan bytes, and a refused one takes nothing', () => {
  const tally = new GrepTally(scan());
  assert.equal(tally.admit(row), true);
  assert.equal(tally.admit(row), false);
  assert.equal(tally.admit({ ...row, utf8Bytes: 4 }), true);
  assert.equal(tally.admit({ ...row, utf8Bytes: 1 }), false);
});

test('DC-54 the next body is matched within the per-file cap, what is left of the total and the context', () => {
  const unbounded = new GrepTally(scan());
  assert.deepEqual(unbounded.nextBounds(), {});
  const tally = new GrepTally(
    scan({ maxCountPerFile: 2, maxTotalMatches: 2, contextLines: 1 }),
  );
  assert.deepEqual(tally.nextBounds(), {
    maxCountPerFile: 2,
    maxTotalMatches: 2,
    contextLines: 1,
  });
  tally.record(row, { matches: [] });
  assert.equal(tally.isFull, false);
  tally.record(row, { matches: [match] });
  assert.equal(tally.nextBounds().maxTotalMatches, 1);
  tally.record(row, { matches: [match] });
  assert.equal(tally.isFull, true);
});

test('DC-54 DC-78 a result names each matching document by its ids and path, with why it is incomplete', () => {
  const tally = new GrepTally(scan());
  tally.record(row, { matches: [] });
  tally.record(row, { matches: [match] });
  assert.deepEqual(tally.toResult('scan-bytes'), {
    kind: 'ok',
    results: [{ documentId: 'd', versionId: 'v', path: 'p', matches: [match] }],
    incomplete: 'scan-bytes',
  });
  assert.equal(tally.toResult().incomplete, undefined);
});
