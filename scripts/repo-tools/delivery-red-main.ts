// How long `main` was red in a period, for delivery.ts.
import type { Issue, MainRun, Period } from './delivery-records.ts';

// red-main.ts opens such an issue when a run on `main` is red.
const ALARM = ': main is green again';
export const isAlarm = ({ title }: Issue): boolean => title.endsWith(ALARM);

/**
 * From each failure to the next run that passed, over all workflows. A run says only how its last
 * attempt ended, so the alarm of red-main.ts tells of a failure that was run again until it passed.
 */
export function measureRedMain(
  runs: MainRun[],
  issues: Issue[],
  { since, until }: Period,
): { minutes: number; times: number } {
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
  const end = Math.min(until.getTime(), Date.now());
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
  return { minutes: Math.round(total / 60_000), times };
}
