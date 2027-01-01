import type { Tx } from '@offscreen/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type {
  FundedTransaction,
  SpendingService,
} from '../spending/spending.service.js';
import type { Submission } from '../schemas/proposal.schema.js';
import type { FailureReason } from '../schemas/shapes.schema.js';
import type { CallTally } from '../story/attempt-end.types.js';
import type { RunningAttempt } from '../story/running-attempt.types.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import type { StoryHostClient } from '../story/story-host.client.js';
import { StoryErased } from '../story/story-play.errors.js';
import type { Mode } from '../story/story-play.types.js';
import type { AttemptCancellation } from './attempt-cancellation.state.js';
import type { AttemptReportService } from './attempt-report.service.js';
import { PublicationCancelled } from './attempt.errors.js';
import type { AttemptRepository } from './attempt.repository.js';
import {
  canFail,
  decideAfterClose,
  decideDelivery,
  decideFailureReason,
  describeUncommitted,
  settledOutcome,
  toStepKind,
  wasSealedBy,
} from './attempt.rules.js';
import { finishOf } from '../story/step-finish.rules.js';
import type {
  AttemptDescription,
  AttemptExecution,
  BegunAttempt,
  Delivery,
  EndedAttempt,
  FailedAttempt,
  FailingAttempt,
  PublishOutcome,
  AttemptRow,
  StepRow,
} from './attempt.types.js';

/** What one publication's transaction works with. */
interface Publication {
  readonly attemptId: string;
  readonly execution: string;
  readonly deliver: Delivery;
}

/** An admitted attempt's whole life: one execution, permission to go on, its end and the report of it. */
export class AttemptService {
  constructor(
    private readonly records: Pick<AttemptRepository, keyof AttemptRepository>,
    private readonly spending: Pick<SpendingService, keyof SpendingService>,
    private readonly access: Pick<StoryAccessService, keyof StoryAccessService>,
    private readonly host: Pick<StoryHostClient, 'announceSilently'>,
    private readonly texts: Pick<TextStoreService, 'isScopeErased'>,
    private readonly reports: Pick<AttemptReportService, 'report'>,
  ) {}

  /** The same execution delivered again finds its attempt running and continues it (SP-51). */
  async begin(
    { attemptId, executionRef }: AttemptExecution,
    requireWriter: (mode: Mode) => void,
  ): Promise<BegunAttempt> {
    const found = await this.records.find(attemptId);
    if (found === undefined) {
      return { kind: 'other', state: 'no attempt' };
    }
    const { operationId } = found.attempt;
    const { mode } = await this.spending.readOperation(attemptId, operationId);
    requireWriter(mode);

    const otherState = await this.spending.inCommittedTransaction(
      { operationId },
      (funding) => this.bindToExecution(funding, attemptId, executionRef),
      (kind) => `the attempt was not begun: ${kind}`,
    );
    return otherState === undefined
      ? {
          kind: 'running',
          attempt: await this.readOwned({ attemptId, executionRef }, mode),
        }
      : { kind: 'other', state: otherState };
  }

  /** This execution's attempt, running, sealed or ended (SP-51, SP-248), in the mode it was admitted in. */
  async readOwned(
    { attemptId, executionRef }: AttemptExecution,
    mode: Mode,
  ): Promise<RunningAttempt> {
    const found = await this.records.find(attemptId);
    if (found?.attempt.executionRef !== executionRef) {
      throw new Error('the attempt is not this execution’s');
    }
    const { attempt, step } = found;
    if (attempt.startedAt === null) {
      throw new Error('a bound attempt has no start time');
    }
    return {
      attemptId,
      storyId: step.storyId,
      stepId: step.id,
      base: step.base,
      kind: toStepKind(step.kind),
      mode,
      actorId: attempt.actorId,
      operationId: attempt.operationId,
      executionRef,
      startedAt: new Date(attempt.startedAt),
      capMicrousd: attempt.capMicrousd,
    };
  }

  /** Asked between the steps of a turn: stops the turn once the attempt may not go on (SP-64, SP-131). */
  async stopIfWithdrawn(
    attempt: RunningAttempt,
    cancellation: AttemptCancellation,
  ): Promise<void> {
    if (cancellation.wasStopped) {
      return;
    }
    const allowed = await this.access.inTransaction((tx) =>
      this.mayContinue(tx, attempt),
    );
    if (!allowed) {
      cancellation.stop();
    }
  }

  /** Asked under the story's lock as each model call is sent and settled, so a revocation or erasure is seen (SP-207). */
  async mayContinue(tx: Tx, attempt: RunningAttempt): Promise<boolean> {
    const progress = await this.records.findProgress(tx, attempt.attemptId);
    if (progress?.state !== 'running' || progress.cancelRequestedAt !== null) {
      return false;
    }
    if (await this.texts.isScopeErased(tx, attempt.storyId)) {
      return false;
    }
    const actor = { userId: attempt.actorId };
    return await this.access.mayPlay(tx, actor, attempt.storyId);
  }

  /** True when this attempt's own execution sealed it, however it has ended since. */
  async hasSealed(attempt: RunningAttempt): Promise<boolean> {
    const found = await this.records.find(attempt.attemptId);
    return wasSealedBy(found, attempt.executionRef);
  }

  /** Stores the proposal of a running attempt; false when it ended. An attempt already sealed stays so. */
  async seal(attemptId: string, proposal: Submission): Promise<boolean> {
    const sealed = await this.access.inTransaction((tx) =>
      this.sealUnlessErased(tx, attemptId, proposal),
    );
    return sealed || (await this.records.findState(attemptId)) === 'sealed';
  }

  /** Publishes a sealed attempt's submission once (SP-80 to SP-85); `tally` is this run's tool calls (SP-227). */
  async publishSealed(
    attemptId: string,
    execution: string,
    deliver: Delivery,
    tally?: Readonly<CallTally>,
  ): Promise<PublishOutcome> {
    const ended = await this.commitPublication({
      attemptId,
      execution,
      deliver,
    });
    if (ended === 'cancelled') {
      return { state: 'cancelled' };
    }
    await this.tellPublication(attemptId, ended, tally);
    return ended.outcome;
  }

  /**
   * Records that an attempt failed and ends its spending (SP-46, SP-172), then tells its readers
   * (SP-180). Only the call that failed it reports the end (SP-224, SP-257).
   */
  async fail(
    attempt: FailingAttempt,
    reason: FailureReason,
    tally?: Readonly<CallTally>,
  ): Promise<FailedAttempt> {
    const failed = await this.spending.inCommittedTransaction(
      { operationId: attempt.operationId },
      (funding) => this.failInTransaction(funding, attempt, reason),
      (kind) => `the failure was not recorded: ${kind}`,
    );
    if (failed === 'other') {
      return failed;
    }
    const { storyId, ...answer } = failed;
    await this.host.announceSilently(storyId);
    if (answer.foundEnded !== true) {
      await this.reports.report(attempt.attemptId, {
        outcome: 'failed',
        reason: answer.reason,
        tally,
      });
    }
    return answer;
  }

  /**
   * SP-130, SP-131: one finance transaction in which `eraseContent` locks the story and erases what it
   * holds (false: no such story) and every attempt ends. When it cannot commit, nothing is erased and
   * the caller repeats it. An attempt opened after the payers were found makes Usage begin again, so
   * `eraseContent` may run more than once (USG-304).
   */
  async failAllOfStory(
    storyId: string,
    eraseContent: (tx: Tx) => Promise<boolean>,
  ): Promise<void> {
    const ended = await this.spending.inCommittedTransaction(
      {
        listOperations: (tx) =>
          this.records.listUnfinishedOperations(tx, storyId),
      },
      (funding) => this.endAllInTransaction(funding, storyId, eraseContent),
      (kind) => `the erasure was not recorded: ${kind}`,
    );
    for (const { attemptId, reason } of ended) {
      await this.reports.report(attemptId, { outcome: 'failed', reason });
    }
  }

  /** SP-115: settles the calls an ended execution left open. */
  async settleLostCalls(
    row: Pick<AttemptRow, 'id' | 'storyId' | 'operationId'> & {
      readonly executionRef: string;
    },
  ): Promise<void> {
    const { id: attemptId, ...call } = row;
    await this.spending.settleLostCalls({ attemptId, ...call });
  }

  async listUnfinished(rows: number): Promise<AttemptRow[]> {
    return await this.records.listUnfinished(rows);
  }

  async markExamined(attemptId: string): Promise<void> {
    await this.records.markExamined(attemptId);
  }

  /** The step an unfinished attempt is at and its mode; undefined when it is gone. */
  async describe(
    row: Pick<AttemptRow, 'id' | 'operationId'>,
  ): Promise<AttemptDescription | undefined> {
    const found = await this.records.find(row.id);
    if (found === undefined) {
      return undefined;
    }
    const { mode } = await this.spending.readOperation(row.id, row.operationId);
    const { storyId, kind } = found.step;
    return { storyId, kind: toStepKind(kind), mode };
  }

  /** Under the story's lock, so that no proposal is stored after its erasure (SP-204, SP-318). */
  private async sealUnlessErased(
    tx: Tx,
    attemptId: string,
    proposal: Submission,
  ): Promise<boolean> {
    const storyId = await this.records.findStoryId(tx, attemptId);
    if (storyId === undefined) {
      return false;
    }
    await this.access.lockStory(tx, storyId);
    if (await this.texts.isScopeErased(tx, storyId)) {
      return false;
    }
    return await this.records.seal(tx, attemptId, proposal);
  }

  /** Answers the attempt's state when it is not this execution's to run. */
  private async bindToExecution(
    funding: FundedTransaction,
    attemptId: string,
    executionRef: string,
  ): Promise<string | undefined> {
    const locked = await this.records.lock(funding.tx, attemptId);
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
    await this.spending.bindExecution(funding, operationId, executionRef);
    await this.records.markRunning(funding.tx, attemptId, executionRef);
    return undefined;
  }

  private async commitPublication(
    publication: Publication,
  ): Promise<EndedAttempt | 'cancelled'> {
    // Read before the transaction: who pays is locked before the story and the attempt are (SP-472).
    const found = await this.records.find(publication.attemptId);
    if (found === undefined) {
      return { outcome: { state: 'refused' } };
    }
    try {
      return await this.spending.inCommittedTransaction(
        { operationId: found.attempt.operationId },
        (funding) => this.endSealed(funding, publication),
        describeUncommitted,
      );
    } catch (error) {
      if (
        error instanceof PublicationCancelled ||
        error instanceof StoryErased
      ) {
        return 'cancelled';
      }
      throw error;
    }
  }

  /** The story is locked before the attempt, and nothing is decided before both are (SP-80, SP-85). */
  private async endSealed(
    funding: FundedTransaction,
    { attemptId, execution, deliver }: Publication,
  ): Promise<EndedAttempt> {
    const { tx } = funding;
    const storyId = await this.records.findStoryId(tx, attemptId);
    if (storyId === undefined) {
      return { outcome: { state: 'refused' } };
    }
    await this.access.lockStory(tx, storyId);
    const row = await this.records.lockWithStep(tx, attemptId);
    if (row === undefined) {
      return { outcome: { state: 'refused' }, storyId };
    }

    const finished = finishOf(row.step, row.setup);
    const settled = settledOutcome(row.attempt, finished, execution);
    if (settled !== undefined) {
      return { outcome: settled, storyId };
    }
    const actor = { userId: row.attempt.actorId };
    if (!(await this.access.mayPlay(tx, actor, storyId))) {
      await this.fence(funding, row, execution);
      return { outcome: { state: 'fenced' }, storyId };
    }
    const number = await this.publishInTransaction(funding, row, {
      attemptId,
      execution,
      deliver,
    });
    const published =
      row.step.kind === 'setup' ? { setup: number } : { passage: number };
    return { outcome: { state: 'published', ...published }, storyId };
  }

  /** The participant may no longer play: nothing is published and the money is closed as failed (SP-85). */
  private async fence(
    funding: FundedTransaction,
    { attempt }: StepRow,
    execution: string,
  ): Promise<void> {
    await this.records.markFenced(funding.tx, attempt.id);
    const closed = await this.spending.close(funding, {
      operationId: attempt.operationId,
      execution,
      outcome: 'failed',
    });
    if (closed !== 'closed') {
      throw new Error(`fenced close refused: ${closed}`);
    }
  }

  /** Saves what the step wrote and closes the money as delivered, both or neither (SP-80). */
  private async publishInTransaction(
    funding: FundedTransaction,
    row: StepRow,
    { execution, deliver }: Publication,
  ): Promise<number> {
    const { operationId } = row.attempt;
    const number = await deliver(funding.tx, row, () =>
      this.requireDeliverable(funding, operationId),
    );
    await this.records.markPublished(funding.tx, row.attempt.id);
    const closed = await this.spending.close(funding, {
      operationId,
      execution,
      outcome: 'delivered',
    });
    if (decideAfterClose(closed) === 'cancel') {
      throw new PublicationCancelled();
    }
    return number;
  }

  private async requireDeliverable(
    funding: FundedTransaction,
    operationId: string,
  ): Promise<void> {
    const ready = await this.spending.readDeliverability(funding, operationId);
    if (decideDelivery(ready) === 'cancel') {
      throw new PublicationCancelled();
    }
  }

  /** A published or fenced step changes what the readers see (SP-180); the call that ended it reports it (SP-224). */
  private async tellPublication(
    attemptId: string,
    { outcome, storyId }: EndedAttempt,
    tally: Readonly<CallTally> | undefined,
  ): Promise<void> {
    const { state, foundEnded } = outcome;
    if (state !== 'published' && state !== 'fenced') {
      return;
    }
    if (storyId !== undefined) {
      await this.host.announceSilently(storyId);
    }
    // Either state is one this call made, unless it says the attempt was found ended.
    if (foundEnded !== true) {
      await this.reports.report(
        attemptId,
        state === 'fenced'
          ? { outcome: 'failed', reason: 'cancelled', tally }
          : { outcome: 'published', tally },
      );
    }
  }

  private async failInTransaction(
    funding: FundedTransaction,
    { attemptId, operationId, executionRef }: FailingAttempt,
    reason: FailureReason,
  ): Promise<
    (Exclude<FailedAttempt, 'other'> & { storyId: string }) | 'other'
  > {
    const { tx } = funding;
    const storyId = await this.records.findStoryId(tx, attemptId);
    if (storyId === undefined) {
      return 'other';
    }
    // The story before the attempt, as every settlement locks them.
    await this.access.lockStory(tx, storyId);
    const locked = await this.records.lock(tx, attemptId);
    if (locked === undefined || !canFail(locked)) {
      return 'other';
    }

    const recorded = decideFailureReason(locked, reason);
    const foundEnded = locked.state === 'failed';
    if (!foundEnded) {
      await this.records.markFailed(tx, attemptId, recorded);
    }
    if (executionRef !== null) {
      const calls = { storyId, operationId, executionRef };
      await this.spending.settleOpenCalls(funding, calls);
    }
    const closed = await this.spending.close(funding, {
      operationId,
      execution: executionRef,
      outcome: 'failed',
    });
    if (closed !== 'closed') {
      throw new Error(`failed close refused: ${closed}`);
    }
    return {
      storyId,
      reason: recorded,
      ...(foundEnded && { foundEnded }),
    };
  }

  /**
   * SP-131: ends every attempt it may and answers which failed, to report once that has committed.
   * They are marked failed in this same transaction, so these ends are its own to report (SP-224).
   */
  private async endAllInTransaction(
    funding: FundedTransaction,
    storyId: string,
    eraseContent: (tx: Tx) => Promise<boolean>,
  ): Promise<{ attemptId: string; reason: FailureReason }[]> {
    const { tx } = funding;
    if (!(await eraseContent(tx))) {
      return [];
    }
    await this.records.requestCancellation(tx, storyId);
    const ended = [];
    for (const row of await this.records.failNotRunning(tx, storyId)) {
      const failed = await this.failInTransaction(funding, row, 'cancelled');
      if (failed !== 'other') {
        ended.push({ attemptId: row.attemptId, reason: failed.reason });
      }
    }
    return ended;
  }
}
