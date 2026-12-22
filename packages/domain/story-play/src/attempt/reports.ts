import { bestEffort } from '../inspection/index.js';
import type { AttemptEndReport, StoryPlayConfig } from '../commands/shared.js';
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

/**
 * SP-224: tells the host that an attempt reached an end, with the identities its records carry.
 * A failing read or report changes nothing (SP-182).
 */
export function reportAttemptEnd(
  config: Pick<StoryPlayConfig, 'db' | 'attemptEnded'>,
  attemptId: string,
  end: Pick<AttemptEndReport, 'outcome' | 'reason'>,
): Promise<void> {
  const sink = config.attemptEnded;
  if (sink === undefined) {
    return Promise.resolve();
  }
  return bestEffort(async () => {
    const found = await readAttempt(config.db, attemptId);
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
    });
  });
}
