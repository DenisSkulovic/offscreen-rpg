import { afterEach, expect, test, vi } from 'vitest';

import { PageLedger } from './pages-ledger.ts';
import {
  hearBoth,
  listReturnFailures,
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
    { atMs: 3_000, ms: 7, failed: false },
    { atMs: 11_500, ms: 3, failed: false },
  ],
  readsFailed: 0,
  away: { missed: 0, lastMs: 2_500 },
  later: { missed: 1, lastMs: 400 },
  refusedWith: [],
};

const toLine = (figures: ReturnFigures) =>
  toReturnsTable([figures]).split('\n')[2];

test('DEV-99 the most within one second counts what lies less than a second apart', () => {
  expect(mostInOneSecond([5_000, 100, 1_099, 900, 1_100])).toBe(3);
  expect(mostInOneSecond([])).toBe(0);
});

afterEach(() => {
  vi.useRealTimers();
});

test('DEV-99 a line tells how returns and reads are spread, what ordinary requests met and who heard', () => {
  expect(toLine(FIGURES)).toBe(
    '| API stopped | 2 | 10.0 | 2 | 0 | 1.0 / 1.0 / 3.5 / 3.5 | 11.0 / 11.0 / 13.5 / 13.5 | 1 | 2 | 4 | 7 / 7 (1/2) | 3 / 3 (0/1) | 0 | 2/2, last 2.5 s | 1/2, last 0.4 s |',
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

test('DEV-99 requests that all failed have no time, and a change that nobody heard no last one', () => {
  const line = toLine({
    ...FIGURES,
    ordinary: [{ atMs: 2_000, ms: 5, failed: true }],
    later: { missed: 2, lastMs: undefined },
  });
  expect(line).toContain('| - / - (1/1) | - / - (0/0) |');
  expect(line).toContain('| 0/2 |');
});

test('DEV-99 a page that missed a change or has no stream fails the run, a failed read does not', () => {
  const heard = { missed: 0, lastMs: 1 };
  const good = { ...FIGURES, later: heard, readsFailed: 7 };
  expect(listReturnFailures([good])).toStrictEqual([]);
  expect(
    listReturnFailures([
      { ...good, away: { missed: 1, lastMs: 1 } },
      { ...good, later: { missed: 2, lastMs: 1 } },
      { ...good, withoutStream: 1, refusedWith: [503] },
    ]),
  ).toStrictEqual([
    'API stopped: 1 of 2 pages did not hear the change made while away within 60 s after the return',
    'API stopped: 2 of 2 pages did not hear a later change within 60 s',
    'API stopped: 1 of 2 pages have no stream at the end (answered HTTP 503)',
  ]);
});

test('DEV-99 pages that missed the change made while away are counted, though they hear a later one', async () => {
  vi.useFakeTimers({ toFake: ['performance'], now: 0 });
  const ledger = new PageLedger([0, 1]);
  ledger.committed(0, 1, 0);
  ledger.committed(1, 1, 0);

  const heard = await hearBoth({
    ledger,
    backAtMs: 0,
    allBack: () => true,
    // Each look is a second later; the first page hears at the third.
    until: async (due) => {
      while (!due()) {
        await vi.advanceTimersByTimeAsync(1_000);
        if (performance.now() === 3_000) {
          ledger.saw(0, 1, performance.now());
        }
      }
    },
    changeLater: () => {
      const at = performance.now();
      ledger.committed(0, 2, at);
      ledger.committed(1, 2, at);
      ledger.saw(0, 2, at + 100);
      ledger.saw(1, 2, at + 200);
      return Promise.resolve(at);
    },
  });

  expect(heard).toStrictEqual({
    away: { missed: 1, lastMs: 3_000 },
    later: { missed: 0, lastMs: 200 },
  });
  expect(listReturnFailures([{ ...FIGURES, ...heard }])).toHaveLength(1);
});
