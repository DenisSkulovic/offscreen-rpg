// What `pnpm dev:load:pages <pages> failures` makes of one failure: who heard of the changes, how
// the returns are spread, the printed table and what fails the run (DEV-99).
import type { PageLedger } from './pages-ledger.ts';
import { toRow, toShares } from './pages-report.ts';
import type { Ordinary } from './pages-watch.ts';

/** A page has this long to learn of a change: after the return, or after a later change. */
const HEARD_WITHIN_MS = 60_000;
/**
 * The later change makes every page read at once, so the figures of the return end before it. They
 * get at least this long: at about 3 ordinary requests a second, some 45 for the percentiles.
 */
const LEAST_AFTER_MS = 15_000;

/** The pages that did not hear a change in time, and how long the last one that did took. */
export interface Heard {
  readonly missed: number;
  readonly lastMs: number | undefined;
}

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
  /** Of the change made while the part was away, and of the one made after the return. */
  readonly away: Heard;
  readonly later: Heard;
  /** The HTTP statuses that left pages without a stream. */
  readonly refusedWith: readonly number[];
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

export interface Hearing {
  readonly ledger: PageLedger;
  readonly backAtMs: number;
  readonly allBack: () => boolean;
  readonly until: (due: () => boolean) => Promise<void>;
  /** Makes version 2, and answers when. */
  readonly changeLater: () => Promise<number>;
}

/**
 * Waits for version 1, made while the part was away, and only then makes version 2: a read of the
 * later one would hide that a page never learned of the first.
 */
export async function hearBoth(hearing: Hearing) {
  const { ledger, backAtMs, allBack, until, changeLater } = hearing;
  const hear = async (
    version: number,
    fromMs: number,
    ready: () => boolean,
  ): Promise<Heard> => {
    await until(
      () =>
        (ledger.listDeaf().length === 0 && ready()) ||
        performance.now() - fromMs >= HEARD_WITHIN_MS,
    );
    const lastAtMs = ledger.findLastHeard(version);
    return {
      missed: ledger.listDeaf().length,
      lastMs: lastAtMs === undefined ? undefined : lastAtMs - fromMs,
    };
  };
  const away = await hear(
    1,
    backAtMs,
    () => performance.now() - backAtMs >= LEAST_AFTER_MS && allBack(),
  );
  const later = await hear(2, await changeLater(), () => true);
  return { away, later };
}

const COLUMNS = [
  'failure',
  'pages',
  'away s',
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
  'heard the change made while away (last, s after the return)',
  'heard a later change (last, s after it)',
];

export const RETURNS_EXPLAINED = [
  'The pages show settled stories, so they do not poll. Away means that connections are reset at once, not that they hang.',
  'Stories change while the part is away: spread over the absence of a service; for a stopped API process all at once.',
  'streams lost: how many open streams ended. 0 means the pages kept their connections.',
  'connected again: when the pages that lost a stream had one again.',
  'most returns / reads in 1 s: how many pages connected, and how many reads of stories began, within the same second, from the loss up to the later change.',
  'most waiting for a connection: requests in line for a database connection at once. In the two API rows only: of the new process, since it listens.',
  'while away / after: one account that watches no page reads its story about 3 times a second, up to the later change. Times are of answered requests; (failed/all).',
].join('\n');

function toSpread(atMs: readonly number[], fromMs: number): string {
  const seconds = atMs.map((at) => (at - fromMs) / 1000);
  return seconds.length === 0 ? '-' : toShares(seconds, [0, 50, 95, 100], 1);
}

function toRequests(requests: readonly Ordinary[]): string {
  const answered = requests.filter((request) => !request.failed);
  const times = answered.map((request) => request.ms);
  const failed = requests.length - answered.length;
  return `${toShares(times, [50, 99])} (${String(failed)}/${String(requests.length)})`;
}

function toHeard({ missed, lastMs }: Heard, pages: number): string {
  const last =
    lastMs === undefined ? '' : `, last ${(lastMs / 1000).toFixed(1)} s`;
  return `${String(pages - missed)}/${String(pages)}${last}`;
}

function toLine(figures: ReturnFigures): string {
  const { pages, lostAtMs, backAtMs, returnsAtMs, ordinary } = figures;
  return toRow([
    figures.failure,
    String(pages),
    ((backAtMs - lostAtMs) / 1000).toFixed(1),
    String(figures.lost),
    String(figures.withoutStream),
    toSpread(returnsAtMs, backAtMs),
    figures.fromLoss ? toSpread(returnsAtMs, lostAtMs) : '-',
    String(mostInOneSecond(returnsAtMs)),
    String(mostInOneSecond(figures.readsAtMs)),
    String(figures.waitingMost),
    toRequests(ordinary.filter((request) => request.atMs < backAtMs)),
    toRequests(ordinary.filter((request) => request.atMs >= backAtMs)),
    String(figures.readsFailed),
    toHeard(figures.away, pages),
    toHeard(figures.later, pages),
  ]);
}

export function toReturnsTable(failures: readonly ReturnFigures[]): string {
  return [
    toRow(COLUMNS),
    toRow(COLUMNS.map(() => '---')),
    ...failures.map(toLine),
  ].join('\n');
}

/** A missed change or a page left without a stream fails the run; failed reads are only counted. */
export function listReturnFailures(
  failures: readonly ReturnFigures[],
): string[] {
  const within = `within ${String(HEARD_WITHIN_MS / 1000)} s`;
  return failures.flatMap((figures) => {
    const { failure, pages, away, later, withoutStream } = figures;
    const of = (count: number) =>
      `${failure}: ${String(count)} of ${String(pages)} pages`;
    const statuses = figures.refusedWith.join(', ');
    return [
      ...(away.missed > 0
        ? [
            `${of(away.missed)} did not hear the change made while away ${within} after the return`,
          ]
        : []),
      ...(later.missed > 0
        ? [`${of(later.missed)} did not hear a later change ${within}`]
        : []),
      ...(withoutStream > 0
        ? [
            `${of(withoutStream)} have no stream at the end${statuses && ` (answered HTTP ${statuses})`}`,
          ]
        : []),
    ];
  });
}
