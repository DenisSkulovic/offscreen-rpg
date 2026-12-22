import type { AttemptAdmissionService } from '../admitting-an-attempt/attempt-admission.service.js';
import type { RetryInput } from '../schemas/shapes.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import { Refused } from '../story-play.errors.js';
import type { Actor } from '../story-play.types.js';
import type { StorySettingRepository } from '../story-setting/story-setting.repository.js';
import type { RetriedAttemptRepository } from './retried-attempt.repository.js';
import { decideRetry } from './retry-step.rules.js';

export interface NextAttempt {
  readonly attemptId: string;
  /** True when this retry was made before and its attempt is the answer (SP-41). */
  readonly replayed: boolean;
}

/** Gives a step whose attempt failed its next attempt, once (SP-40 to SP-44). */
export class NextAttemptService {
  constructor(
    private readonly retried: Pick<
      RetriedAttemptRepository,
      'find' | 'findNumbered'
    >,
    private readonly settings: Pick<StorySettingRepository, 'readMode'>,
    private readonly attempts: Pick<
      AttemptAdmissionService,
      'requireAdmissible' | 'admit'
    >,
  ) {}

  /** The new attempt starts from the step's own base and captured configuration. */
  async admitAfter(
    funding: FundedTransaction,
    actor: Actor,
    { storyId, attemptId, maximum }: RetryInput,
  ): Promise<NextAttempt> {
    const { tx } = funding;
    const found = await this.retried.find(tx, storyId, attemptId);
    if (found === undefined) {
      throw new Refused({ refused: 'not_found' });
    }
    const { attempt, step } = found;
    const next = await this.retried.findNumbered(
      tx,
      step.id,
      attempt.number + 1,
    );
    const decision = decideRetry({ attempt, step, next });
    if (decision.kind === 'repeated') {
      return { attemptId: decision.attemptId, replayed: true };
    }
    if (decision.kind === 'refused') {
      throw new Refused(decision.refusal);
    }

    const { number, step: kind } = decision;
    const mode = await this.settings.readMode(tx, storyId);
    this.attempts.requireAdmissible({ kind, mode, maximum });
    const newAttemptId = await this.attempts.admit(funding, actor, {
      storyId,
      stepId: step.id,
      number,
      kind,
      mode,
    });
    return { attemptId: newAttemptId, replayed: false };
  }
}
