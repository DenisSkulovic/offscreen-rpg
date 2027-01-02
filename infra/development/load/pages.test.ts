import { expect, test } from 'vitest';

import { PageLedger } from './pages-ledger.ts';
import {
  listFailures,
  toPagesTable,
  toPercentile,
  type SceneFigures,
} from './pages-report.ts';
import { readPageSettings } from './pages-settings.ts';

test('DEV-95 opens 250 pages and watches for 30 seconds unless told otherwise', () => {
  expect(readPageSettings([], {})).toStrictEqual({ pages: 250, seconds: 30 });
  expect(readPageSettings(['2000'], { LOAD_SECONDS: '5' })).toStrictEqual({
    pages: 2000,
    seconds: 5,
  });
});

test.each([['0'], ['-1'], ['2.5'], ['many'], ['']])(
  'DEV-95 refuses "%s" as a number of pages',
  (given) => {
    expect(() => readPageSettings([given], {})).toThrow('whole number');
  },
);

test('DEV-96 a page that has not learned of the last change of its story is deaf', () => {
  // Pages 0 and 1 watch story 0, page 2 story 1.
  const ledger = new PageLedger([0, 0, 1]);
  ledger.committed(0, 1, 100);
  ledger.committed(1, 1, 100);
  ledger.saw(0, 1, 130);
  expect(ledger.listDeaf()).toStrictEqual([1, 2]);
  ledger.saw(1, 1, 150);
  ledger.saw(2, 1, 160);
  expect(ledger.listDeaf()).toStrictEqual([]);
  ledger.committed(0, 2, 200);
  expect(ledger.listDeaf()).toStrictEqual([0, 1]);
});

test('DEV-95 the time of each change runs from its commit to the read that first showed it', () => {
  const ledger = new PageLedger([0]);
  ledger.committed(0, 1, 100);
  ledger.committed(0, 2, 200);
  ledger.saw(0, 2, 250);
  ledger.saw(0, 2, 900);
  expect(ledger.listLatencies()).toStrictEqual([150, 50]);
});

test('DEV-95 a percentile is the smallest value that holds that share', () => {
  const values = [50, 10, 40, 20, 30];
  expect(
    [50, 95, 99].map((share) => toPercentile(values, share)),
  ).toStrictEqual([30, 50, 50]);
  expect(toPercentile([], 50)).toBeUndefined();
});

const FIGURES: SceneFigures = {
  scene: 'quiet',
  pages: 2,
  seconds: 10,
  statements: 120,
  connectionWaits: { most: 3, share: 0.25 },
  rssMb: 200,
  eventLoopMs: { p99: 2, max: 9 },
  driverLoopMs: 4,
  closed: 0,
  deaf: 0,
  commitToPageMs: [5, 7],
  ordinaryMs: [1, 3],
  ordinaryRefused: 0,
};

test('DEV-95 the report has one line for each scene with what it cost', () => {
  const [, , line] = toPagesTable([FIGURES]).split('\n');
  expect(line).toBe(
    '| quiet | 2 | 12.0 | 90.0 | 3 (25%) | 200 | 2.0 / 9.0 | 2/2 | 0 | 5 / 7 / 7 | 1 / 3 | 4.0 |',
  );
});

test('DEV-96 a scene with a deaf page fails, and so does one with a refused ordinary request', () => {
  expect(listFailures([FIGURES])).toStrictEqual([]);
  expect(
    listFailures([
      { ...FIGURES, deaf: 1 },
      { ...FIGURES, scene: 'busy', ordinaryRefused: 2 },
    ]),
  ).toStrictEqual([
    'quiet: 1 of 2 pages did not hear of the last change',
    'busy: 2 ordinary requests failed',
  ]);
});
