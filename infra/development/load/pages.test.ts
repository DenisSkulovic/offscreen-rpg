import { expect, test, vi } from 'vitest';

import { StoryPage } from './pages-client.ts';
import { PageLedger } from './pages-ledger.ts';
import {
  listFailures,
  toPagesTable,
  toPercentile,
  type SceneFigures,
} from './pages-report.ts';
import { readPageSettings } from './pages-settings.ts';
import { watch } from './pages-watch.ts';

test('DEV-95 opens 250 pages and watches for 30 seconds unless told otherwise', () => {
  expect(readPageSettings([], {})).toStrictEqual({ pages: 250, seconds: 30 });
  expect(readPageSettings(['2000'], { LOAD_SECONDS: '45' })).toStrictEqual({
    pages: 2000,
    seconds: 45,
  });
});

test('DEV-98 plays the failures when asked for them, and refuses another word', () => {
  expect(readPageSettings(['25', 'failures'], {})).toMatchObject({
    pages: 25,
    failures: true,
  });
  expect(() => readPageSettings(['25', 'failure'], {})).toThrow('failures');
});

test.each([['5'], ['20'], ['0']])(
  'DEV-95 refuses to watch for "%s" seconds, which is no multiple of 15',
  (given) => {
    expect(() => readPageSettings([], { LOAD_SECONDS: given })).toThrow(
      'LOAD_SECONDS',
    );
  },
);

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

test('DEV-95 counts the changes that a page has not seen', () => {
  const ledger = new PageLedger([0, 0]);
  ledger.committed(0, 1, 100);
  ledger.committed(0, 2, 200);
  ledger.saw(0, 2, 250);
  ledger.saw(1, 1, 250);
  expect(ledger.countUnseen()).toBe(1);
});

test('DEV-96 a page counts each read that was refused or got no answer', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockRejectedValueOnce(new Error('reset'))
      .mockResolvedValue(Response.json({ title: 'v1' })),
  );
  const page = new StoryPage({ url: 'http://x', cookie: 'c', storyId: 's' });
  await page.read();
  await page.read();
  await page.read();
  expect(page.failedReads).toBe(2);
});

test('DEV-95 a page without a connection asks as the web page does, and starts again when its story changed', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  let title = 'v1';
  const asked: number[] = [];
  const start = performance.now();
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      asked.push((performance.now() - start) / 1000);
      return Promise.resolve(Response.json({ title }));
    }),
  );
  const page = new StoryPage({ url: 'http://x', cookie: 'c', storyId: 's' });
  page.ask();
  await vi.advanceTimersByTimeAsync(31_000);
  title = 'v2';
  await vi.advanceTimersByTimeAsync(12_000);
  page.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  // The first read starts the waits: 2, 3, 5 and then 10 s. The one at 41 s shows the change.
  expect(asked).toStrictEqual([1, 3, 6, 11, 21, 31, 41, 43]);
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
  perPage: true,
  connectionWaits: { most: 3, share: 0.25 },
  finalWaits: { most: 7, share: 0.5 },
  rssMb: 200,
  eventLoopMs: { p99: 2, max: 9 },
  driverLoopMs: 4,
  closed: 0,
  deaf: 0,
  readsFailed: 0,
  commitToPageMs: [5, 7],
  ordinaryMs: [1, 3],
  ordinaryRefused: 0,
};

test('DEV-95 the report has one line for each scene with what it cost', () => {
  const [, , line] = toPagesTable([FIGURES]).split('\n');
  expect(line).toBe(
    '| quiet | 2 | 12.0 | 90.0 | 3 (25%) | 7 (50%) | 200 | 2.0 / 9.0 | 2/2 | 0 | 0 | - | 5 / 7 / 7 | 1 / 3 | 4.0 |',
  );
});

test('DEV-95 every row of the report has as many cells, so that it is drawn as a table', () => {
  const cells = toPagesTable([FIGURES])
    .split('\n')
    .map((row) => row.split('|').length);
  expect(new Set(cells).size).toBe(1);
});

test('DEV-95 pages of which only some watch the change have no figure for each page', () => {
  const [, , line] = toPagesTable([
    { ...FIGURES, perPage: false, unseen: 4 },
  ]).split('\n');
  expect(line).toContain('| 12.0 | - | 3 (25%) |');
  expect(line).toContain('| 0 | 4 |');
});

test('DEV-96 a scene with a deaf page fails, and so does one with a refused ordinary request', () => {
  expect(listFailures([FIGURES])).toStrictEqual([]);
  expect(
    listFailures([
      { ...FIGURES, deaf: 1, readsFailed: 3 },
      { ...FIGURES, scene: 'busy', ordinaryRefused: 2 },
    ]),
  ).toStrictEqual([
    'quiet: 1 of 2 pages did not hear of the last change',
    'quiet: 3 reads of pages failed',
    'busy: 2 ordinary requests failed',
  ]);
});

test('DEV-95 pages that ask are told of no change, so they have no figure for it', () => {
  const [, , line] = toPagesTable([
    { ...FIGURES, finalWaits: undefined },
  ]).split('\n');
  expect(line).toContain('| 3 (25%) | - | 200 |');
});

test('DEV-95 no ordinary request begins before the cost of the scene has been read', async () => {
  const order: string[] = [];
  let statements = 100;
  const noted = <T>(name: string, answer: () => T) =>
    vi.fn(() => {
      order.push(name);
      return answer();
    });

  const watched = await watch({
    api: {
      reset: noted('reset', () => undefined),
      sample: noted('sample', () =>
        Promise.resolve({
          rssMb: 1,
          waitingMost: 2,
          waitingShare: 0.5,
          loopP99Ms: 3,
          loopMaxMs: 4,
        }),
      ),
    },
    countStatements: noted('count', () => Promise.resolve((statements += 7))),
    stand: noted('stand', () => Promise.resolve()),
    readOrdinary: noted('ordinary', () => Promise.resolve('v1')),
  });

  const first = order.indexOf('ordinary');
  expect(order.slice(0, first)).toStrictEqual([
    'reset',
    'count',
    'stand',
    'count',
    'sample',
  ]);
  expect(order).toContain('ordinary');
  expect(order.filter((step) => step === 'stand')).toHaveLength(2);
  expect(watched).toMatchObject({
    statements: 7,
    connectionWaits: { most: 2, share: 0.5 },
    ordinaryRefused: 0,
  });
});

test('DEV-96 an ordinary request without an answer is counted', async () => {
  const watched = await watch({
    api: {
      reset: () => undefined,
      sample: () =>
        Promise.resolve({
          rssMb: 1,
          waitingMost: 0,
          waitingShare: 0,
          loopP99Ms: 0,
          loopMaxMs: 0,
        }),
    },
    countStatements: () => Promise.resolve(0),
    stand: () => Promise.resolve(),
    readOrdinary: () => Promise.reject(new Error('reset')),
  });
  expect(watched.ordinaryRefused).toBe(watched.ordinaryMs.length);
  expect(watched.ordinaryRefused).toBeGreaterThan(0);
});
