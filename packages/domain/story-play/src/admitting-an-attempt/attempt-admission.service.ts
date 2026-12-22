import { randomUUID } from 'node:crypto';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import { Refused } from '../story-play.errors.js';
import type { Actor, Mode, StepKind } from '../story-play.types.js';
import {
  admissionRefusal,
  toUsageAllocation,
  type AdmissionRequest,
  type AdmissionSettings,
} from './attempt-admission.rules.js';
import type { AttemptRepository } from './attempt.repository.js';

export interface NewAttempt {
  readonly storyId: string;
  readonly stepId: string;
  /** 1 for a new step, one more for each retry of it. */
  readonly number: number;
  readonly kind: StepKind;
  readonly mode: Mode;
}

/** Admits an attempt to write a step: checks it is allowed, sets its cost aside and records it. */
export class AttemptAdmissionService {
  constructor(
    private readonly spending: SpendingService,
    private readonly attempts: AttemptRepository,
    private readonly settings: AdmissionSettings,
    private readonly clock: () => Date,
  ) {}

  /** Asked before anything is written, so that a refusal comes before any other work. */
  requireAdmissible(request: AdmissionRequest): void {
    const refusal = admissionRefusal(this.settings, request);
    if (refusal !== undefined) {
      throw new Refused(refusal);
    }
  }

  /** Returns the attempt's id. The money comes first because the attempt's row refers to it. */
  async admit(
    funding: FundedTransaction,
    actor: Actor,
    attempt: NewAttempt,
  ): Promise<string> {
    const { storyId, kind, mode } = attempt;
    const limits = this.settings.policy[kind][mode];
    const cap = BigInt(limits.cap);
    const attemptId = randomUUID();
    const startDeadline = this.clock().getTime() + limits.deadlineMs;
    const accountId = await this.spending.lockPayer(funding, actor);
    const operationId = await this.spending.openOperation(funding, {
      taskKey: `story-play:attempt:${attemptId}`,
      mode,
      accountId,
      actorId: actor.userId,
      allocations: [toUsageAllocation(this.settings.routes, mode, cap)],
      maxAttempts: limits.steps,
      // The operation outlives a late start by the time the work may take (SP-110).
      deadline: new Date(startDeadline + limits.deadlineMs).toISOString(),
      purpose: 'story-step',
      storyId,
    });
    await this.attempts.saveAdmitted(funding.tx, {
      id: attemptId,
      storyId,
      stepId: attempt.stepId,
      number: attempt.number,
      actorId: actor.userId,
      operationId,
      capMicrousd: Number(cap),
      startDeadline: new Date(startDeadline).toISOString(),
    });
    return attemptId;
  }
}
