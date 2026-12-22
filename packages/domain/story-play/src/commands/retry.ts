import { and, eq } from 'drizzle-orm';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { retryInputSchema, type RetryInput } from '../schemas/shapes.js';
import { decideRetry } from './retry-decision.js';
import { lockAndAuthorize, storyMode } from './story.js';
import { Refused } from '../story-play.errors.js';
import { refuse } from '../refusal.mapper.js';
import type { Actor, Result } from '../story-play.types.js';
import type { StoryPlayServices } from '../story-play.module.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { AttemptAdmissionService } from '../admitting-an-attempt/attempt-admission.service.js';
import type { Tx } from '@offscreen/db';

export interface Retried {
  readonly attemptId: string;
  readonly replayed: boolean;
}

/** The named attempt must belong to this story; its successor, if any, is the replay (SP-41). */
async function named(tx: Tx, input: RetryInput) {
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
async function admitRetry(
  attempts: AttemptAdmissionService,
  funding: FundedTransaction,
  actor: Actor,
  input: RetryInput,
): Promise<Retried> {
  const { tx } = funding;
  const found = await named(tx, input);
  const decision = decideRetry(found);
  if (decision.kind === 'repeated') {
    return { attemptId: decision.attemptId, replayed: true };
  }
  if (decision.kind === 'refused') {
    throw new Refused(decision.refusal);
  }
  const { number, step: kind } = decision;
  const mode = await storyMode(tx, input.storyId);
  attempts.requireAdmissible({
    kind,
    mode,
    maximum: input.maximum,
  });
  const attemptId = await attempts.admit(funding, actor, {
    stepId: found.step.id,
    storyId: input.storyId,
    number,
    kind,
    mode,
  });
  return { attemptId, replayed: false };
}

export async function retry(
  { spending, attempts, launcher }: StoryPlayServices,
  actor: Actor,
  raw: unknown,
): Promise<Result<Retried>> {
  const parsed = retryInputSchema.safeParse(raw);
  if (!parsed.success) {
    return refuse('invalid_input');
  }
  const input = parsed.data;
  const outcome = await spending.inTransaction(async (funding) => {
    await lockAndAuthorize(funding.tx, actor, input.storyId);
    return await admitRetry(attempts, funding, actor, input);
  });
  if ('refused' in outcome) {
    return outcome;
  }
  if (!outcome.replayed) {
    await launcher.launch(input.storyId, outcome.attemptId);
  }
  return outcome;
}
