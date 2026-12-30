// The measures of delivery that pull requests and their checks give.
import { print, share } from './delivery-output.ts';
import {
  CODE_CHECKS,
  isImportant,
  type Issue,
  type MergedPullRequest,
  type Run,
} from './delivery-records.ts';

export function printMerged(
  merged: MergedPullRequest[],
  issues: Issue[],
): void {
  const important = new Set(
    issues.filter(isImportant).map(({ number }) => number),
  );
  const named = merged.map(({ body, closes }) => [
    ...closes,
    ...Array.from(body.matchAll(/Part of #(\d+)/gi), (match) =>
      Number(match[1]),
    ),
  ]);
  const serving = named.filter((numbers) =>
    numbers.some((number) => important.has(number)),
  ).length;
  const without = named.filter((numbers) => numbers.length === 0).length;
  print(
    'Pull requests for P0 and P1',
    `${share(serving, merged.length)}, ${String(without)} name no issue`,
  );
}

export function printStages(merged: MergedPullRequest[]): void {
  const printMedian = (name: string, spans: number[]): void => {
    const sorted = spans.toSorted((a, b) => a - b);
    const upper = sorted[sorted.length >> 1] ?? 0;
    const lower = sorted[(sorted.length - 1) >> 1] ?? 0;
    const minutes = Math.round((lower + upper) / 2 / 60_000);
    print(`${name}, median`, `${String(minutes)} min`);
  };
  printMedian(
    'Opened to merged',
    merged.map((one) => one.mergedAt.getTime() - one.createdAt.getTime()),
  );
  printMedian(
    'Opened to ready',
    merged.map((one) => one.readyAt.getTime() - one.createdAt.getTime()),
  );
  printMedian(
    'Ready to merged',
    merged.map((one) => one.mergedAt.getTime() - one.readyAt.getTime()),
  );
}

/** What the merged ones cost; the runs of the others belong to the period that merges them. */
export function printCodeRuns(runs: Run[], merged: MergedPullRequest[]): void {
  const branches = new Set(merged.map(({ headRefName }) => headRefName));
  const started = runs.filter(
    ({ workflowName, headBranch }) =>
      workflowName === CODE_CHECKS && branches.has(headBranch),
  );
  const cancelled = started.filter(
    ({ conclusion }) => conclusion === 'cancelled',
  );
  const each =
    merged.length === 0
      ? ''
      : `${(started.length / merged.length).toFixed(1)}, `;
  print(
    'Code check runs per merged',
    `${each}${String(started.length)} runs, ${String(cancelled.length)} cancelled`,
  );
}

export function printFirstRuns(runs: Run[]): void {
  const firstSha = new Map<string, string>();
  const byBranch = new Map<string, string[]>();
  for (const { headBranch, headSha, conclusion } of runs) {
    const first = firstSha.get(headBranch) ?? headSha;
    firstSha.set(headBranch, first);
    if (headSha === first) {
      byBranch.set(headBranch, [
        ...(byBranch.get(headBranch) ?? []),
        conclusion,
      ]);
    }
  }
  const firstRuns = [...byBranch.values()];
  const green = firstRuns.filter((results) =>
    results.every((result) => result === 'success'),
  ).length;
  const replaced = firstRuns.filter(
    (results) =>
      results.includes('cancelled') &&
      results.every((result) => ['success', 'cancelled'].includes(result)),
  ).length;
  print(
    'First push green in CI',
    `${share(green, firstRuns.length - replaced)}, ${String(replaced)} more replaced by a newer push`,
  );
}
