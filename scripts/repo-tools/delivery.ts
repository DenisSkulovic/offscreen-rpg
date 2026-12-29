// Prints the measures of delivery (.agents/references/delivery.md, "The measures").
// Usage: pnpm repo:delivery [--since <5h | 7d | time>] [--until <2h | 1d | time>] [--agreed <462,463>] [--used <5>]
// Without --since: the last 7 days. --agreed names the issues that the owner chose for the session,
// --used the percent of the weekly allowance that it took.
import process from 'node:process';
import { parseArgs } from 'node:util';
import {
  type Issue,
  type MainRun,
  type Period,
  type PullRequest,
  readAllowance,
  readIssues,
  readMainRuns,
  readMerged,
  readOpen,
  readRuns,
  type Run,
} from './delivery-records.ts';

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
const now = Date.now();

function timeOf(value: string): Date {
  const span = /^(\d+)([hd])$/.exec(value);
  const time = span
    ? new Date(now - Number(span[1]) * (span[2] === 'h' ? 1 : 24) * HOUR)
    : new Date(value);
  if (Number.isNaN(time.getTime())) {
    process.stderr.write(
      `Not a time: "${value}". Use 5h, 7d or 2026-12-29T18:00Z.\n`,
    );
    process.exit(2);
  }
  return time;
}

const hours = (ms: number): string => `${(ms / HOUR).toFixed(1)} h`;
const percent = (part: number, whole: number): string =>
  whole === 0 ? '' : ` (${String(Math.round((100 * part) / whole))}%)`;
const share = (part: number, whole: number): string =>
  `${String(part)} of ${String(whole)}${percent(part, whole)}`;
const print = (name: string, value: string): void => {
  process.stdout.write(`${name.padEnd(36)}${value}\n`);
};

const isImportant = ({ priority }: Issue): boolean =>
  priority === 'P0' || priority === 'P1';
const isEpic = ({ labels }: Issue): boolean => labels.includes('epic');
// red-main.ts opens such an issue when a run on `main` is red.
const ALARM = ': main is green again';
const isAlarm = ({ title }: Issue): boolean => title.endsWith(ALARM);

/** The value of what was finished: epics, and issues that belong to none. */
function printValue(
  issues: Issue[],
  used: number | null,
  { since, until }: Period,
): void {
  const finished = issues.filter(
    (issue) =>
      issue.closedAt !== null &&
      issue.closedAt >= since &&
      issue.closedAt <= until &&
      issue.stateReason === 'COMPLETED' &&
      !issue.isPart &&
      !isAlarm(issue),
  );
  const values = finished
    .flatMap(({ value }) => value ?? [])
    .toSorted((a, b) => b - a);
  const total = values.reduce((sum, value) => sum + value, 0);
  const made = values.length === 0 ? '' : ` (${values.join(' + ')})`;
  const ratio =
    used === null ? '' : `, ${(total / used).toFixed(1)} for each percent used`;
  print(
    'Value finished',
    `${String(total)}${made}${ratio}, ${String(finished.length - values.length)} without a value`,
  );
}

function readUsed(): number | null {
  if (values.used === undefined) {
    return null;
  }
  const used = Number(values.used);
  if (!(used > 0) || values.since === undefined) {
    process.stderr.write('--used needs a percentage above 0, and --since.\n');
    process.exit(2);
  }
  return used;
}

function printFinished(issues: Issue[], { since, until }: Period): void {
  const isWithin = (time: Date | null): boolean =>
    time !== null && time >= since && time <= until;
  const finished = issues.filter(
    (issue) =>
      isWithin(issue.closedAt) &&
      issue.stateReason === 'COMPLETED' &&
      !isEpic(issue) &&
      !isAlarm(issue),
  );
  const important = finished.filter(isImportant).length;
  print('Finished issues that are P0 or P1', share(important, finished.length));
}

function printAgreed(issues: Issue[], agreed: string, { until }: Period): void {
  const numbers = [...new Set(agreed.split(',').map(Number))];
  const chosen = issues.filter(({ number }) => numbers.includes(number));
  if (chosen.length !== numbers.length) {
    process.stderr.write(`Not all of these are issues: "${agreed}".\n`);
    process.exit(2);
  }
  const closed = chosen.filter(
    ({ closedAt }) => closedAt !== null && closedAt <= until,
  );
  const built = closed.filter(({ stateReason }) => stateReason === 'COMPLETED');
  print(
    'Agreed issues finished',
    `${share(built.length, chosen.length)}, ${String(closed.length - built.length)} closed without building`,
  );
}

/**
 * From each failure to the next run that passed, over all workflows. A run says only how its last
 * attempt ended, so the alarm of red-main.ts tells of a failure that was run again until it passed.
 */
function printRedMain(
  runs: MainRun[],
  issues: Issue[],
  { since, until }: Period,
): void {
  const events = [
    ...runs
      .filter(({ conclusion }) => !['', 'cancelled'].includes(conclusion))
      .map((run) => ({
        workflow: run.workflowName,
        at: run.updatedAt.getTime(),
        isRed: run.conclusion !== 'success',
      })),
    ...issues.filter(isAlarm).map(({ title, createdAt }) => ({
      workflow: title.slice(0, -ALARM.length),
      at: createdAt.getTime(),
      isRed: true,
    })),
  ].toSorted((a, b) => a.at - b.at);
  const red = new Set<string>();
  const end = Math.min(until.getTime(), now);
  let from = 0;
  let times = 0;
  let total = 0;
  const count = (to: number): void => {
    const length = Math.min(to, end) - Math.max(from, since.getTime());
    times += length > 0 ? 1 : 0;
    total += Math.max(0, length);
  };
  for (const { workflow, at, isRed } of events) {
    const wasRed = red.size > 0;
    if (isRed) {
      red.add(workflow);
      from = wasRed ? from : at;
    } else {
      red.delete(workflow);
      if (wasRed && red.size === 0) {
        count(at);
      }
    }
  }
  if (red.size > 0) {
    count(end);
  }
  print(
    'main was red',
    `${String(Math.round(total / 60_000))} min, ${String(times)} times`,
  );
}

function printMerged(merged: PullRequest[], issues: Issue[]): void {
  const important = new Set(
    issues.filter(isImportant).map(({ number }) => number),
  );
  const named = merged.map(({ body, closingIssuesReferences }) => [
    ...closingIssuesReferences.map(({ number }) => number),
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
  const open = merged
    .map(({ createdAt, mergedAt }) =>
      mergedAt ? mergedAt.getTime() - createdAt.getTime() : 0,
    )
    .toSorted((a, b) => a - b);
  print('Opened to merged, median', hours(open[open.length >> 1] ?? 0));
}

function printFirstRuns(runs: Run[]): void {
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
    `${share(green, firstRuns.length)}, ${String(replaced)} replaced by a newer push`,
  );
}

function printIssues(name: string, issues: Issue[]): void {
  print(name, String(issues.length));
  for (const { number, title } of issues) {
    process.stdout.write(`  #${String(number)} ${title}\n`);
  }
}

function printSupply(open: PullRequest[], issues: Issue[]): void {
  const waiting = open.filter(({ isDraft }) => !isDraft);
  const oldest = Math.max(
    0,
    ...waiting.map(({ createdAt }) => now - createdAt.getTime()),
  );
  print(
    'Pull requests waiting',
    `${String(waiting.length)}, the oldest opened ${hours(oldest)} ago`,
  );
  const important = issues.filter(
    (issue) => issue.state === 'OPEN' && isImportant(issue),
  );
  const needsOwner = (issue: Issue): boolean =>
    issue.labels.includes('needs decision') ||
    (isEpic(issue) && issue.parts === 0);
  const unbegun = important.filter(
    (issue) =>
      !isEpic(issue) &&
      !needsOwner(issue) &&
      !['In progress', 'Waiting for you'].includes(issue.status ?? ''),
  );
  printIssues(
    'P0 and P1 that can start now',
    unbegun.filter(({ isBlocked }) => !isBlocked),
  );
  printIssues(
    'P0 and P1 behind another issue',
    unbegun.filter(({ isBlocked }) => isBlocked),
  );
  printIssues('P0 and P1 the owner must plan', important.filter(needsOwner));
}

function printAllowance(): void {
  const allowance = readAllowance();
  if (!allowance || allowance.resetsAt <= now) {
    print('Weekly allowance used', 'unknown, see /usage');
    return;
  }
  const { used, readAt, resetsAt } = allowance;
  const passed = Math.round(100 * (1 - (resetsAt - readAt) / WEEK));
  print(
    'Weekly allowance used',
    `${String(used)}% when ${String(passed)}% of the week had passed (read ${hours(now - readAt)} ago)`,
  );
  // As if the rest of the week went like its beginning; the first day is too short to tell.
  const atReset = Math.round((100 * used) / Math.max(passed, 1));
  const left =
    atReset > 100 ? 'nothing, it ends before' : `${String(100 - atReset)}%`;
  print('Left over at the reset', passed < 15 ? 'too early to tell' : left);
}

const { values } = parseArgs({
  options: {
    since: { type: 'string' },
    until: { type: 'string', default: '0h' },
    agreed: { type: 'string' },
    used: { type: 'string' },
  },
});
const used = readUsed();
const period = {
  since: timeOf(values.since ?? '7d'),
  until: timeOf(values.until),
};
const [issues, merged, runs, mainRuns, open] = await Promise.all([
  readIssues(),
  readMerged(period),
  readRuns(period),
  readMainRuns(period),
  readOpen(),
]);
process.stdout.write(
  `From ${period.since.toISOString()} to ${period.until.toISOString()}\n`,
);
if (values.agreed !== undefined) {
  printAgreed(issues, values.agreed, period);
}
printValue(issues, used, period);
printFinished(issues, period);
printRedMain(mainRuns, issues, period);
printMerged(merged, issues);
printFirstRuns(runs);
process.stdout.write('\nToday\n');
printSupply(open, issues);
printAllowance();
