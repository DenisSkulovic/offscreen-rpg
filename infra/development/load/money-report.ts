// What `pnpm dev:load:money` counts and prints (DEV-75, DEV-78, DEV-79).

/** Changes a second that Usage is to make with the delay (issue #630). */
const OBJECTIVE = 1250;

export interface Round {
  readonly name: string;
  readonly seconds: number;
  readonly changes: number;
  readonly steps: number;
  /** Each try of a change, the refused ones included. */
  readonly timesMs: readonly number[];
  readonly refusals: Readonly<Record<string, number>>;
  readonly roundTripMs: number;
}

export interface Machine {
  /** The load average before the command began its own work. */
  readonly loadBefore: number;
  readonly processors: number;
}

/** DEV-79: counts a `busy` change, which is tried again; any other answer is an error. */
export function countBusy(
  refusals: Record<string, number>,
  answer: { readonly kind: string; readonly code?: string },
): void {
  const named = answer.code ?? answer.kind;
  if (named !== 'busy') {
    throw new Error(`dev: the measurement ends: a change answered ${named}`);
  }
  refusals[named] = (refusals[named] ?? 0) + 1;
}

/** The value below which `share` of the sorted values lie. */
export function percentile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length * share)] ?? 0;
}

const WIDTHS = [16, 10, 8, 8, 8, 12];

const toRow = (cells: readonly string[]) =>
  cells.map((cell, at) => cell.padEnd(WIDTHS[at] ?? 0)).join(' ');

const rate = (count: number, { seconds }: Round) => count / seconds;

function toCells(round: Round): readonly string[] {
  const refused = Object.entries(round.refusals).map(
    ([code, count]) => `${code} ${String(count)}`,
  );
  return [
    round.name,
    rate(round.changes, round).toFixed(0),
    rate(round.steps, round).toFixed(1),
    percentile(round.timesMs, 0.5).toFixed(1),
    percentile(round.timesMs, 0.95).toFixed(1),
    round.roundTripMs.toFixed(2),
    refused.join(', ') || 'none',
  ];
}

function toLoad({ loadBefore, processors }: Machine): string {
  const busy =
    loadBefore > processors / 4
      ? ' The computer was busy: the figures may be too low.'
      : '';
  return `Load average before the run: ${loadBefore.toFixed(1)} on ${String(processors)} processors.${busy}`;
}

/** The printed result; the last round is the one with the delay. */
export function toReport(rounds: readonly Round[], machine: Machine): string {
  const header = [
    'database',
    'changes/s',
    'steps/s',
    'p50 ms',
    'p95 ms',
    'SELECT 1 ms',
    'refused',
  ];
  const last = rounds.at(-1);
  const made = last === undefined ? 0 : rate(last.changes, last);
  return [
    toLoad(machine),
    '',
    toRow(header),
    ...rounds.map((round) => toRow(toCells(round))),
    '',
    `Objective: ${String(OBJECTIVE)} changes/s with the 1 ms delay (issue #630): the last round made ${made.toFixed(0)}.`,
  ].join('\n');
}
