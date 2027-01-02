// What `pnpm dev:load:pages` prints, and what makes it end with an error (DEV-95, DEV-96).
import { CHECK_SECONDS } from './pages-settings.ts';

/** The most requests that waited for a connection at once, and in what share of the looks any did. */
export interface Waits {
  readonly most: number;
  readonly share: number;
}

export interface SceneFigures {
  readonly scene: string;
  readonly pages: number;
  /** How long the scene was watched; the statements are of this time. */
  readonly seconds: number;
  /** Of a time without ordinary requests. */
  readonly statements: number;
  /** Whether every page does the same, so that a figure for one page says something. */
  readonly perPage: boolean;
  readonly connectionWaits: Waits;
  /** During the one change of all stories at once; none where no page is told of it. */
  readonly finalWaits?: Waits | undefined;
  readonly rssMb: number;
  readonly eventLoopMs: { readonly p99: number; readonly max: number };
  /** Of the program that plays the pages: high, and it measures itself. */
  readonly driverLoopMs: number;
  /** Streams that the API closed. */
  readonly closed: number;
  readonly deaf: number;
  readonly readsFailed: number;
  /** Of a story that changes often, before its last change. */
  readonly unseen?: number | undefined;
  readonly commitToPageMs: readonly number[];
  readonly ordinaryMs: readonly number[];
  readonly ordinaryRefused: number;
}

/** The smallest of the values that holds `share` percent of them. */
export function toPercentile(
  values: readonly number[],
  share: number,
): number | undefined {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((share / 100) * sorted.length) - 1)];
}

const COLUMNS = [
  'scene',
  'pages',
  'statements/s',
  'statements a page in 15 s',
  'most waiting for a connection (share of time)',
  'the same in the change of all stories',
  'memory MB',
  'event loop delay p99 / max ms',
  'heard',
  'streams closed',
  'reads failed',
  'changes a page never saw',
  'commit to page p50 / p95 / p99 ms',
  'ordinary request p50 / p99 ms',
  'driver delay p99 ms',
];

export const toRow = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;

export function toPagesTable(scenes: readonly SceneFigures[]): string {
  return [
    toRow(COLUMNS),
    toRow(COLUMNS.map(() => '---')),
    ...scenes.map(toLine),
  ].join('\n');
}

/** Why the run fails; empty when it does not. */
export function listFailures(scenes: readonly SceneFigures[]): string[] {
  return scenes.flatMap((figures) => {
    const { scene, pages, deaf, readsFailed, ordinaryRefused } = figures;
    return [
      ...(deaf > 0
        ? [
            `${scene}: ${String(deaf)} of ${String(pages)} pages did not hear of the last change`,
          ]
        : []),
      ...(readsFailed > 0
        ? [`${scene}: ${String(readsFailed)} reads of pages failed`]
        : []),
      ...(ordinaryRefused > 0
        ? [`${scene}: ${String(ordinaryRefused)} ordinary requests failed`]
        : []),
    ];
  });
}

/** The percentiles of the values, side by side. */
export function toShares(
  values: readonly number[],
  shares: readonly number[],
  digits = 0,
): string {
  return shares
    .map((share) => toPercentile(values, share)?.toFixed(digits) ?? '-')
    .join(' / ');
}

const toWaits = ({ most, share }: Waits) =>
  `${String(most)} (${(share * 100).toFixed(0)}%)`;

function toLine(figures: SceneFigures): string {
  const { pages, seconds, statements, eventLoopMs } = figures;
  const perSecond = statements / seconds;
  return toRow([
    figures.scene,
    String(pages),
    perSecond.toFixed(1),
    figures.perPage ? ((perSecond * CHECK_SECONDS) / pages).toFixed(1) : '-',
    toWaits(figures.connectionWaits),
    figures.finalWaits === undefined ? '-' : toWaits(figures.finalWaits),
    figures.rssMb.toFixed(0),
    `${eventLoopMs.p99.toFixed(1)} / ${eventLoopMs.max.toFixed(1)}`,
    `${String(pages - figures.deaf)}/${String(pages)}`,
    String(figures.closed),
    String(figures.readsFailed),
    figures.unseen === undefined ? '-' : String(figures.unseen),
    toShares(figures.commitToPageMs, [50, 95, 99]),
    toShares(figures.ordinaryMs, [50, 99]),
    figures.driverLoopMs.toFixed(1),
  ]);
}
