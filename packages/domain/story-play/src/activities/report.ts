// What an Activity report says beyond its name: where the execution is, which story records
// it worked on, and how it came out. Only ids, numbers and code words get through.
import { codeWord } from '../writing/steps/settlement-report.js';
import type { ActivityRuntime } from './runtime.js';
import type { ActivityFacts, ActivityOutcome } from './types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Fields = Readonly<Record<string, unknown>>;

const fields = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {};

const id = (value: unknown): string | undefined =>
  typeof value === 'string' && UUID.test(value) ? value : undefined;

/** Drops the fields that were not found. */
const present = <T extends object>(entry: {
  [K in keyof T]: T[K] | undefined;
}): T =>
  Object.fromEntries(
    Object.entries(entry).filter(([, value]) => value !== undefined),
  ) as T;

/** The `<n>` of a step id `<turnId>:s<n>`. */
function stepNumber(stepId: unknown): number | undefined {
  const found = typeof stepId === 'string' && /:s(\d{1,6})$/.exec(stepId);
  return found ? Number(found[1]) : undefined;
}

export function factsOf(
  runtime: () => ActivityRuntime,
  input: unknown,
): ActivityFacts {
  let execution: Partial<ActivityFacts> = {};
  try {
    const { run, activityId } = runtime();
    execution = { workflowId: run.workflowId, runId: run.runId, activityId };
  } catch {
    // Outside a Workflow there is no execution to name.
  }
  const given = fields(input);
  const call = fields(given.call);
  return present<ActivityFacts>({
    ...execution,
    storyId: id(given.storyId),
    attemptId: id(given.attemptId),
    step: stepNumber(given.stepId ?? fields(given.request).stepId),
    try: typeof given.try === 'number' ? given.try : undefined,
    toolCall: typeof call.ordinal === 'number' ? call.ordinal : undefined,
  });
}

/** A returned result's own verdict. `storyId` is known only after `bind`. */
export function outcomeOf(result: unknown): ActivityOutcome {
  const returned = fields(result);
  const outcome = fields(returned.outcome);
  const verdict = outcome.kind === undefined ? returned : outcome;
  return present<ActivityOutcome>({
    storyId: id(returned.storyId),
    outcome: codeWord(verdict.kind ?? verdict.status),
    reason: codeWord(verdict.reason ?? verdict.code ?? verdict.failureCode),
  });
}
