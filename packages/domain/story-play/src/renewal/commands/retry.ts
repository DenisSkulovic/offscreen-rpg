import { and, eq } from 'drizzle-orm';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { retryInputSchema, type RetryInput } from '../schemas/shapes.js';
import {
  admitAttempt,
  requireAdmissible,
  requireModeOffered,
  type Funded,
} from './admit.js';
import { afterCommit, runFunded } from './run.js';
import { lockAndAuthorize, storyMode } from './story.js';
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

/** The named attempt must belong to this story; its successor, if any, is the replay (SP-41). */
async function named(funded: Funded, input: RetryInput) {
  const { tx } = funded;
  const [found] = await tx
    .select({ attempt: storyAttempt, step: storyStep })
    .from(storyAttempt)
    .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
    .where(
      and(
        eq(storyAttempt.id, input.attemptId),
        eq(storyStep.storyId, input.storyId),
      ),
    );
  if (found === undefined) {
    throw new Refused(refuse('not_found'));
  }
  const [next] = await tx
    .select({ id: storyAttempt.id })
    .from(storyAttempt)
    .where(
      and(
        eq(storyAttempt.stepId, found.step.id),
        eq(storyAttempt.number, found.attempt.number + 1),
      ),
    );
  return { ...found, next };
}

/** SP-40 to SP-44: a new attempt of the same step, from the same base and captured configuration. */
async function admitRetry(funded: Funded, input: RetryInput): Promise<Retried> {
  const found = await named(funded, input);
  if (found.next !== undefined) {
    return { attemptId: found.next.id, replayed: true };
  }
  if (found.attempt.state === 'held') {
    throw new Refused(refuse('outcome_uncertain'));
  }
  if (found.attempt.state !== 'failed' && found.attempt.state !== 'fenced') {
    throw new Refused(refuse('not_retryable'));
  }
  const { config, tx, actor } = funded;
  const kind = found.step.kind === 'opening' ? 'opening' : 'continuation';
  const mode = await storyMode(tx, input.storyId);
  requireModeOffered(config, mode);
  const cap = await requireAdmissible(tx, config, actor, {
    kind,
    mode,
    maximum: input.maximum,
  });
  const attemptId = await admitAttempt(funded, {
    stepId: found.step.id,
    storyId: input.storyId,
    number: found.attempt.number + 1,
    kind,
    mode,
    cap,
  });
  return { attemptId, replayed: false };
}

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
    await lockAndAuthorize(tx, actor, input.storyId);
    return await admitRetry({ tx, fin, config, actor }, input);
  });
  if ('refused' in outcome) {
    return outcome;
  }
  if (!outcome.replayed) {
    await afterCommit(config, input.storyId, outcome.attemptId);
  }
  return outcome;
}
