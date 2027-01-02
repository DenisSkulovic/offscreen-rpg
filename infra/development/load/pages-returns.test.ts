import { expect, test } from 'vitest';

import {
  listReturnFailures,
  mayChangeLast,
  mostInOneSecond,
  toReturnsTable,
  type ReturnFigures,
} from './pages-returns.ts';

const FIGURES: ReturnFigures = {
  failure: 'API stopped',
  pages: 2,
  fromLoss: true,
  lostAtMs: 1_000,
  backAtMs: 11_000,
  lost: 2,
  withoutStream: 0,
  returnsAtMs: [14_500, 12_000],
  readsAtMs: [12_000, 12_500, 14_500],
  waitingMost: 4,
  ordinary: [
    { atMs: 2_000, ms: 5, failed: true },
    { atMs: 11_500, ms: 3, failed: false },
  ],
  readsFailed: 0,
  deaf: 0,
};

const toLine = (figures: ReturnFigures) =>
  toReturnsTable([figures]).split('\n')[2];

test('DEV-99 the most within one second counts what lies less than a second apart', () => {
  expect(mostInOneSecond([5_000, 100, 1_099, 900, 1_100])).toBe(3);
  expect(mostInOneSecond([])).toBe(0);
});

test('DEV-99 a line tells how returns and reads are spread, and what ordinary requests met', () => {
  expect(toLine(FIGURES)).toBe(
    '| API stopped | 2 | 2 | 0 | 1.0 / 1.0 / 3.5 / 3.5 | 11.0 / 11.0 / 13.5 / 13.5 | 1 | 2 | 4 | 5 / 5 (1) | 3 / 3 (0) | 0 | 2/2 |',
  );
});

test('DEV-99 a failure that costs no stream has no time of return, and only a stopped process one from the loss', () => {
  const lineOfNone = toLine({
    ...FIGURES,
    fromLoss: false,
    lost: 0,
    returnsAtMs: [],
  });
  expect(lineOfNone).toContain('| 0 | 0 | - | - | 0 |');
});

test('DEV-99 every row has as many cells, so that it is drawn as a table', () => {
  const cells = toReturnsTable([FIGURES])
    .split('\n')
    .map((row) => row.split('|').length);
  expect(new Set(cells).size).toBe(1);
});

test('DEV-99 only a page that has not learned of the last change fails the run', () => {
  expect(listReturnFailures([{ ...FIGURES, readsFailed: 7 }])).toStrictEqual(
    [],
  );
  expect(listReturnFailures([{ ...FIGURES, deaf: 1 }])).toStrictEqual([
    'API stopped: 1 of 2 pages did not hear of the last change 60 s after it was back',
  ]);
});

test.each([
  [14, true, true, false],
  [15, true, true, true],
  [30, false, true, false],
  [30, true, false, false],
  [45, false, false, true],
])(
  'DEV-99 %i s after the part is back, with all pages back %s and all told %s, the last change is due: %s',
  (seconds, allBack, allHeard, due) => {
    expect(mayChangeLast(seconds * 1000, allBack, allHeard)).toBe(due);
  },
);
