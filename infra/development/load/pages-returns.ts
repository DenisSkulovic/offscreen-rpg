// What `pnpm dev:load:pages <pages> failures` makes of one failure: how the returns are spread,
// when the last change is due, the printed table and what fails the run (DEV-99).
import { toPercentile } from './pages-report.ts';
import type { Ordinary } from './pages-watch.ts';

/** Pages and an API process have this long to settle before the last change, at least and at most. */
const SETTLE_MS = { least: 15_000, most: 45_000 } as const;
/** After the part is back, a page has this long to learn of the last change. */
export const HEARD_WITHIN_MS = 60_000;

export interface ReturnFigures {
  readonly failure: string;
  readonly pages: number;
  /** The part was the API process, so the time from its loss says something too. */
  readonly fromLoss: boolean;
  readonly lostAtMs: number;
  readonly backAtMs: number;
  /** Streams that ended. */
  readonly lost: number;
  readonly withoutStream: number;
  /** When each stream was open again, and when each read began, up to the last change. */
  readonly returnsAtMs: readonly number[];
  readonly readsAtMs: readonly number[];
  readonly waitingMost: number;
  /** Up to the last change. */
  readonly ordinary: readonly Ordinary[];
  readonly readsFailed: number;
  readonly deaf: number;
}

/** The most of the moments that lie within one second. */
export function mostInOneSecond(atMs: readonly number[]): number {
  const sorted = atMs.toSorted((a, b) => a - b);
  let first = 0;
  let most = 0;
  for (const [last, at] of sorted.entries()) {
    while (at - (sorted[first] ?? at) >= 1000) {
      first += 1;
    }
    most = Math.max(most, last - first + 1);
  }
  return most;
}

/** Whether to make the last change now, so long after the part came back. */
export function mayChangeLast(
  sinceBackMs: number,
  allBack: boolean,
  allHeard: boolean,
): boolean {
  return (
    sinceBackMs >= SETTLE_MS.most ||
    (sinceBackMs >= SETTLE_MS.least && allBack && allHeard)
  );
}

const COLUMNS = [
  'failure',
  'pages',
  'streams lost',
  'without a stream at the end',
  'connected again, s after the part was back: first / p50 / p95 / last',
  'the same, s after the loss',
  'most returns in 1 s',
  'most reads in 1 s',
  'most waiting for a connection',
  'ordinary request p50 / p99 ms (failed) while away',
  'the same after',
  'reads failed',
  'heard the last change',
];

export const RETURNS_EXPLAINED = [
  'streams lost: how many open streams ended. 0 means the pages kept their connections.',
  'connected again: when the pages that lost a stream had one again.',
  'most returns / reads in 1 s: how many pages connected, and how many reads of stories began, within the same second, from the loss up to the last change.',
  'most waiting for a connection: requests in line for a database connection at once; of a new API process, since it listens.',
  'while away / after: one account that watches no page reads its story about 3 times a second, until the last change.',
  'heard the last change: pages that read the change made after the part was back.',
].join('\n');

const toRow = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;

function toSpread(atMs: readonly number[], fromMs: number): string {
  const seconds = atMs.map((at) => (at - fromMs) / 1000);
  return seconds.length === 0
    ? '-'
    : [0, 50, 95, 100]
        .map((share) => toPercentile(seconds, share)?.toFixed(1))
        .join(' / ');
}

function toRequests(requests: readonly Ordinary[]): string {
  const times = requests.map((request) => request.ms);
  const [p50, p99] = [50, 99].map(
    (share) => toPercentile(times, share)?.toFixed(0) ?? '-',
  );
  const failed = requests.filter((request) => request.failed).length;
  return `${String(p50)} / ${String(p99)} (${String(failed)})`;
}

function toLine(figures: ReturnFigures): string {
  const { pages, backAtMs, returnsAtMs, ordinary } = figures;
  return toRow([
    figures.failure,
    String(pages),
    String(figures.lost),
    String(figures.withoutStream),
    toSpread(returnsAtMs, backAtMs),
    figures.fromLoss ? toSpread(returnsAtMs, figures.lostAtMs) : '-',
    String(mostInOneSecond(returnsAtMs)),
    String(mostInOneSecond(figures.readsAtMs)),
    String(figures.waitingMost),
    toRequests(ordinary.filter((request) => request.atMs < backAtMs)),
    toRequests(ordinary.filter((request) => request.atMs >= backAtMs)),
    String(figures.readsFailed),
    `${String(pages - figures.deaf)}/${String(pages)}`,
  ]);
}

export function toReturnsTable(failures: readonly ReturnFigures[]): string {
  return [
    toRow(COLUMNS),
    toRow(COLUMNS.map(() => '---')),
    ...failures.map(toLine),
  ].join('\n');
}

/** Only a page that missed the last change fails the run; failed reads and requests are counted. */
export function listReturnFailures(
  failures: readonly ReturnFigures[],
): string[] {
  return failures.flatMap(({ failure, pages, deaf }) =>
    deaf > 0
      ? [
          `${failure}: ${String(deaf)} of ${String(pages)} pages did not hear of the last change ${String(HEARD_WITHIN_MS / 1000)} s after it was back`,
        ]
      : [],
  );
}
