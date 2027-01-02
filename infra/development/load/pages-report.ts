// What `pnpm dev:load:pages` prints, and what makes it end with an error (DEV-95, DEV-96).

export interface SceneFigures {
  readonly scene: string;
  readonly pages: number;
  /** How long the scene was watched; the statements are of this time. */
  readonly seconds: number;
  /** Without those of the ordinary requests. */
  readonly statements: number;
  /** The most requests that waited for a connection at once, and in what share of the looks any did. */
  readonly connectionWaits: { readonly most: number; readonly share: number };
  readonly rssMb: number;
  readonly eventLoopMs: { readonly p99: number; readonly max: number };
  /** Of the program that plays the pages: high, and it measures itself. */
  readonly driverLoopMs: number;
  /** Streams that the API closed. */
  readonly closed: number;
  readonly deaf: number;
  readonly commitToPageMs: readonly number[];
  readonly ordinaryMs: readonly number[];
  readonly ordinaryRefused: number;
}

/** The interval in which an open page looks at its rights. */
const CHECK_SECONDS = 15;

/** The smallest of the values that holds `share` percent of them. */
export function toPercentile(
  values: readonly number[],
  share: number,
): number | undefined {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((share / 100) * sorted.length) - 1)];
}

export function toPagesTable(scenes: readonly SceneFigures[]): string {
  return [
    '| scene | pages | statements/s | statements a page in 15 s | most waiting for a connection (share of time) | memory MB | event loop delay p99 / max ms | heard | streams closed | commit to page p50 / p95 / p99 ms | ordinary request p50 / p99 ms | driver delay p99 ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...scenes.map(toLine),
  ].join('\n');
}

/** Why the run fails; empty when it does not. */
export function listFailures(scenes: readonly SceneFigures[]): string[] {
  return scenes.flatMap(({ scene, pages, deaf, ordinaryRefused }) => [
    ...(deaf > 0
      ? [
          `${scene}: ${String(deaf)} of ${String(pages)} pages did not hear of the last change`,
        ]
      : []),
    ...(ordinaryRefused > 0
      ? [`${scene}: ${String(ordinaryRefused)} ordinary requests failed`]
      : []),
  ]);
}

function toShares(
  values: readonly number[],
  shares: readonly number[],
): string {
  return shares
    .map((share) => toPercentile(values, share)?.toFixed(0) ?? '-')
    .join(' / ');
}

function toLine(figures: SceneFigures): string {
  const { pages, seconds, statements, connectionWaits, eventLoopMs } = figures;
  const perSecond = statements / seconds;
  return `| ${[
    figures.scene,
    String(pages),
    perSecond.toFixed(1),
    ((perSecond * CHECK_SECONDS) / pages).toFixed(1),
    `${String(connectionWaits.most)} (${(connectionWaits.share * 100).toFixed(0)}%)`,
    figures.rssMb.toFixed(0),
    `${eventLoopMs.p99.toFixed(1)} / ${eventLoopMs.max.toFixed(1)}`,
    `${String(pages - figures.deaf)}/${String(pages)}`,
    String(figures.closed),
    toShares(figures.commitToPageMs, [50, 95, 99]),
    toShares(figures.ordinaryMs, [50, 99]),
    figures.driverLoopMs.toFixed(1),
  ].join(' | ')} |`;
}
