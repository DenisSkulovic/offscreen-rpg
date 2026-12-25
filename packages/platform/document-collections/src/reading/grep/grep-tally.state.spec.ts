import { expect, test } from 'vitest';
import { GrepTally } from './grep-tally.state.js';
import type { ScanOptions } from './grep.types.js';

const row = {
  documentId: 'd',
  versionId: 'v',
  path: 'p',
  text: 'x',
  utf8Bytes: 6,
};
const match = { line: 1, column: 0, text: 'x' };

function makeScan(changes: Partial<ScanOptions> = {}): ScanOptions {
  return {
    maxScanBytes: 10,
    pageSize: 1,
    pageMaxBytes: 1,
    matcher: { matchBody: () => Promise.reject(new Error('unused')) },
    deadlineAt: 0,
    ...changes,
  };
}

test('DC-90 bodies are admitted up to exactly the scan bytes, and a refused one takes nothing', () => {
  const tally = new GrepTally(makeScan({ maxScanBytes: 10 }));

  const admitted = [6, 6, 4, 1].map((utf8Bytes) =>
    tally.admit({ ...row, utf8Bytes }),
  );

  expect(admitted).toStrictEqual([true, false, true, false]);
});

test('DC-54 a grep without limits bounds no body', () => {
  expect(new GrepTally(makeScan()).nextBounds()).toStrictEqual({});
});

test('DC-54 DC-137 the next body is matched within the limit of a document, what is left of the total, and the context', () => {
  const tally = new GrepTally(
    makeScan({ maxCountPerFile: 2, maxTotalMatches: 2, contextLines: 1 }),
  );

  tally.record(row, { matches: [match] });

  expect(tally.nextBounds()).toStrictEqual({
    maxCountPerFile: 2,
    maxTotalMatches: 1,
    contextLines: 1,
  });
});

test.each([
  { found: [match], full: false },
  { found: [match, match], full: true },
])(
  'DC-54 whether a total of 2 is reached after $found.length is $full',
  ({ found, full }) => {
    const tally = new GrepTally(makeScan({ maxTotalMatches: 2 }));

    tally.record(row, { matches: found });

    expect(tally.isFull).toBe(full);
  },
);

test('DC-54 DC-78 DC-137 a result names each matching document by its ids and path, and why it is incomplete', () => {
  const tally = new GrepTally(makeScan());
  tally.record({ ...row, path: 'other' }, { matches: [] });
  tally.record(row, { matches: [match] });

  const result = tally.toResult('scan_bytes');

  expect(result).toStrictEqual({
    kind: 'ok',
    results: [{ documentId: 'd', versionId: 'v', path: 'p', matches: [match] }],
    incomplete: 'scan_bytes',
  });
});

test('DC-78 a grep that read everything does not say that it is incomplete', () => {
  expect(new GrepTally(makeScan()).toResult()).toStrictEqual({
    kind: 'ok',
    results: [],
    incomplete: undefined,
  });
});
