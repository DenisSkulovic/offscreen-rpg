import { and, eq } from 'drizzle-orm';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { retryInputSchema } from '../schemas/shapes.js';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
} from './admit.js';
import { modeOf } from './read-start.js';
import { afterCommit, runFunded } from './run.js';
import { lockAndAuthorize } from './story.js';
import {
  Refused,
  refuse,
  type Actor,
  type Result,
  type StoryPlayConfig,
} from './shared.js';

export interface Retried {
  readonly attemptId: string;
  readonly replayed: boolean;
}

/** SP-40 to SP-44: a new attempt of the same step, from the same base and captured configuration. */
export async function retry(
  config: StoryPlayConfig,
  actor: Actor,
  raw: unknown,
): Promise<Result<Retried>> {
  const parsed = retryInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  const outcome = await runFunded(config, async (tx, fin) => {
    const { storyId } = input;
    await lockAndAuthorize(tx, actor, storyId);
    const [named] = await tx
      .select({ attempt: storyAttempt, step: storyStep })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(
        and(
          eq(storyAttempt.id, input.attemptId),
          eq(storyStep.storyId, storyId),
        ),
      );
    if (named === undefined) {
      throw new Refused(refuse('not_found'));
    }
    const [next] = await tx
      .select({ id: storyAttempt.id })
      .from(storyAttempt)
      .where(
        and(
          eq(storyAttempt.stepId, named.step.id),
          eq(storyAttempt.number, named.attempt.number + 1),
        ),
      );
    if (next !== undefined) {
      return { attemptId: next.id, replayed: true };
    }
    if (named.attempt.state === 'held') {
      throw new Refused(refuse('outcome_uncertain'));
    }
    if (named.attempt.state !== 'failed') {
      throw new Refused(refuse('not_retryable'));
    }
    const kind = named.step.kind === 'opening' ? 'opening' : 'continuation';
    const mode = modeOf(named.step.mode);
    requireModeOffered(config, mode);
    const cap = await requireAdmissible(tx, config, actor, {
      kind,
      mode,
      maximum: input.maximum,
    });
    const attemptId = await admitAttempt(tx, fin, config, actor, {
      stepId: named.step.id,
      storyId,
      number: named.attempt.number + 1,
      kind,
      mode,
      cap,
    });
    return { attemptId, replayed: false, fresh: true as const };
  });
  if ('fresh' in outcome) {
    await afterCommit(config, input.storyId, outcome.attemptId);
    return { attemptId: outcome.attemptId, replayed: false };
  }
  return outcome;
}
