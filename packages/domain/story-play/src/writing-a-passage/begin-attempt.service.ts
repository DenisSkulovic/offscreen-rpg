import type { Db } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import type { AttemptOperationService } from '../spending/attempt-operation.service.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { AttemptRunRepository } from './attempt-run.repository.js';
import type { RunningAttempt } from './running-attempt.types.js';
import { requireWriterModel, type WriterModels } from './writer-model.rules.js';

const { captures } = createStoryTransactionServices();

export type BegunAttempt =
  | { readonly kind: 'running'; readonly attempt: RunningAttempt }
  /** The attempt is not for this execution to run: its state decides what happens next. */
  | { readonly kind: 'other'; readonly state: string };

/** Takes an attempt into work: one execution runs it, and only on the configuration it was admitted on. */
export class BeginAttemptService {
  constructor(
    private readonly db: Db,
    private readonly operations: AttemptOperationService,
    private readonly attempts: AttemptRunRepository,
    private readonly models: WriterModels,
  ) {}

  /** The same execution delivered again finds its attempt running and continues it (SP-175). */
  async begin(attemptId: string, executionRef: string): Promise<BegunAttempt> {
    const found = await this.attempts.find(attemptId);
    if (found === undefined) {
      return { kind: 'other', state: 'no attempt' };
    }
    const { operationId } = found.attempt;
    const { mode } = await this.operations.read(attemptId, operationId);
    requireWriterModel(this.models, mode);

    const otherState = await this.operations.inTransaction(
      (funding) => this.bindToExecution(funding, attemptId, executionRef),
      (status) => `the attempt was not begun: ${status}`,
    );
    return otherState === undefined
      ? await this.readRunning(attemptId, executionRef)
      : { kind: 'other', state: otherState };
  }

  /** Whether the story's configuration is still the one this step was admitted on (SP-52). */
  async hasAdmittedConfiguration({
    storyId,
    stepId,
  }: Pick<RunningAttempt, 'storyId' | 'stepId'>): Promise<boolean> {
    const admitted = await this.attempts.findConfigurationRevision(stepId);
    const current = await this.db.transaction((tx) =>
      captures.readForAdmission(tx, storyId),
    );
    return admitted === current.configurationRevision;
  }

  /** Answers the attempt's state when it is not this execution's to run. */
  private async bindToExecution(
    funding: FundedTransaction,
    attemptId: string,
    executionRef: string,
  ): Promise<string | undefined> {
    const locked = await this.attempts.lock(funding.tx, attemptId);
    if (locked === undefined) {
      return 'missing';
    }
    if (locked.state === 'running' && locked.executionRef === executionRef) {
      return undefined;
    }
    if (locked.state !== 'admitted') {
      return locked.state;
    }
    const { operationId } = locked;
    await this.operations.bindExecution(funding, operationId, executionRef);
    await this.attempts.markRunning(funding.tx, attemptId, executionRef);
    return undefined;
  }

  private async readRunning(
    attemptId: string,
    executionRef: string,
  ): Promise<BegunAttempt> {
    const found = await this.attempts.find(attemptId);
    if (found === undefined) {
      return { kind: 'other', state: 'missing' };
    }
    const { attempt, step } = found;
    const { operationId } = attempt;
    const { mode } = await this.operations.read(attemptId, operationId);
    if (attempt.startedAt === null) {
      throw new Error('a running attempt has no start time');
    }
    return {
      kind: 'running',
      attempt: {
        attemptId,
        storyId: step.storyId,
        stepId: step.id,
        kind: step.kind === 'opening' ? 'opening' : 'continuation',
        mode,
        actorId: attempt.actorId,
        operationId,
        executionRef,
        startedAt: new Date(attempt.startedAt),
        capMicrousd: attempt.capMicrousd,
      },
    };
  }
}
