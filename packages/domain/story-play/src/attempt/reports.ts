import { bestEffort } from '../inspection/index.js';
import type { AttemptEndReport, CallTally } from '../attempt-end.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import { readAttempt } from './context.js';
import type { AttemptDeps } from './deps.js';

/** SP-181: offers model output to the preview; a failing or absent sink changes nothing. */
export function reportPreview(
  deps: AttemptDeps,
  attemptId: string,
  text: string,
): Promise<void> {
  const sink = deps.preview;
  return sink === undefined
    ? Promise.resolve()
    : bestEffort(() => sink(attemptId, text));
}

/** How long making a report may take; a slow read or sink is left behind (SP-227). */
const REPORT_WAIT_MS = 5_000;

async function within(ms: number, work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

type Attempts = NonNullable<
  Awaited<ReturnType<typeof readAttempt>>
>['operation']['attempts'];

/** SP-227: the model calls sent or possibly sent, and what Usage has settled of them. */
function totalsOf(attempts: Attempts) {
  const sent = attempts.filter(
    ({ state }) => state === 'authorized' || state === 'settled',
  );
  const measured = (name: string) =>
    sent.reduce((sum, call) => sum + (call.measurements?.[name] ?? 0), 0);
  const cost = sent.reduce((sum, call) => sum + (call.costMicrousd ?? 0n), 0n);
  return {
    modelCalls: sent.length,
    inputTokens: measured('input_tokens'),
    outputTokens: measured('output_tokens'),
    costUsd: Number(cost) / 1e6,
    costEstimatedCalls: sent.filter((call) => call.costBasis === 'estimated')
      .length,
  };
}

/** How an attempt ended, and the calls of its run where the run that ended it made them. */
type AttemptEnding = Pick<AttemptEndReport, 'outcome' | 'reason'> & {
  readonly tally?: Readonly<CallTally> | undefined;
};

/**
 * SP-224: tells the host that an attempt reached an end, with the identities its records carry.
 * A failing or slow read or report changes nothing (SP-182, SP-227).
 */
export function reportAttemptEnd(
  config: Pick<StoryPlayConfig, 'db' | 'usage' | 'attemptEnded'>,
  attemptId: string,
  end: AttemptEnding,
): Promise<void> {
  const sink = config.attemptEnded;
  if (sink === undefined) {
    return Promise.resolve();
  }
  const report = async () => {
    const found = await readAttempt(config, attemptId);
    if (found === undefined) {
      return;
    }
    await sink({
      storyId: found.step.storyId,
      attemptId,
      stepKind: found.step.kind === 'opening' ? 'opening' : 'continuation',
      mode: found.mode,
      outcome: end.outcome,
      ...(end.reason !== undefined && { reason: end.reason }),
      ...totalsOf(found.operation.attempts),
      ...end.tally,
    });
  };
  return bestEffort(() => within(REPORT_WAIT_MS, report()));
}
