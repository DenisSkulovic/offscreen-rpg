import type { Db, Tx } from '@offscreen/db';
import type {
  ModelCallInput,
  ModelCallService,
  ModelExecutionServices,
  StepInvoker,
  StepSource,
} from '@offscreen/model-execution';
import type {
  CloseInput,
  FinanceLock,
  FinanceResult,
  OpenInput,
  UsageServices,
} from '@offscreen/usage/composition';
import {
  Refused,
  StoryPlayOutcomeUnknown,
  StoryPlayUnavailable,
} from '../story/story-play.errors.js';
import type { Actor, Refusal } from '../story/story-play.types.js';
import type { StoryAccessService } from '../story/story-access.service.js';
import {
  describeRefused,
  spendingRefusal,
  type RefusalWording,
} from './spending.rules.js';

/** A transaction that may spend: Usage asks for the lock as proof that it was opened for that. */
export interface FundedTransaction {
  readonly tx: Tx;
  readonly financeLock: FinanceLock;
}

/** An attempt as Usage knows it: its operation and the execution that spends from it. */
export interface AttemptSpending {
  readonly storyId: string;
  readonly operationId: string;
  readonly executionRef: string;
}

/** What a model call needs beyond whose money it spends. */
export type FundedStepOptions = Omit<
  StepSource,
  'operationId' | 'execution' | 'scope'
>;

/** Spends a participant's allowance through Usage, on the model calls of their attempts too. */
export class SpendingService {
  constructor(
    private readonly db: Db,
    private readonly usage: UsageServices,
    private readonly modelExecution: Pick<
      ModelExecutionServices,
      'calls' | 'budget'
    >,
    private readonly access: Pick<StoryAccessService, 'lockStory'>,
  ) {}

  /** Saves all of the work or none of it: a thrown refusal rolls it back and is the answer. */
  async inTransaction<T>(
    work: (funding: FundedTransaction) => Promise<T>,
  ): Promise<T | Refusal> {
    let result;
    try {
      result = await this.usage.finance.financeTransaction(
        this.db,
        (tx, financeLock) => work({ tx, financeLock }),
      );
    } catch (error) {
      if (error instanceof Refused) {
        return error.refusal;
      }
      throw error;
    }
    switch (result.status) {
      case 'committed':
        return result.value;
      case 'commitUnknown':
        throw new StoryPlayOutcomeUnknown();
      case 'denied':
        throw new StoryPlayUnavailable(result.reason);
      case 'conflict':
        throw new StoryPlayUnavailable('conflict');
    }
  }

  /** The account that pays for what the actor asks; locked before anything else is, so its answer holds. */
  async lockPayer(
    { tx, financeLock }: FundedTransaction,
    actor: Actor,
    wording: RefusalWording = 'step',
  ): Promise<string> {
    const payer = await this.usage.accounts.lockPayer(
      tx,
      financeLock,
      actor.userId,
    );
    if (payer.status !== 'denied') {
      return payer.accountId;
    }
    // A step meets only a missing payer as a refusal; an illustration meets whatever Usage's words map.
    const refusal =
      wording === 'illustration' || payer.reason === 'payer_missing'
        ? spendingRefusal(payer.reason)
        : undefined;
    if (refusal === undefined) {
      throw new Error(describeRefused(wording, 'payer', payer.reason));
    }
    throw new Refused(refusal);
  }

  /** Sets the requested amount aside from the payer's allowance; returns the Usage operation that holds it. */
  async openOperation(
    { tx, financeLock }: FundedTransaction,
    request: OpenInput,
    wording: RefusalWording = 'step',
  ): Promise<string> {
    const opened = await this.usage.operations.openOperation(
      tx,
      financeLock,
      request,
    );
    if (opened.status === 'denied') {
      const refusal = spendingRefusal(opened.reason);
      if (refusal === undefined) {
        throw new Error(describeRefused(wording, 'operation', opened.reason));
      }
      throw new Refused(refusal);
    }
    if (opened.status !== 'opened') {
      throw new Error(`unexpected operation outcome: ${opened.status}`);
    }
    return opened.operationId;
  }

  /** For work nobody waits to be refused: what did not commit is an error, in the caller's words. */
  async inCommittedTransaction<T>(
    work: (funding: FundedTransaction) => Promise<T>,
    describeFailure: (
      status: Exclude<FinanceResult<T>['status'], 'committed'>,
    ) => string,
  ): Promise<T> {
    const result = await this.usage.finance.financeTransaction(
      this.db,
      (tx, financeLock) => work({ tx, financeLock }),
    );
    if (result.status !== 'committed') {
      throw new Error(describeFailure(result.status));
    }
    return result.value;
  }

  async readOperation(attemptId: string, operationId: string) {
    const operation = await this.usage.reports.readOperation(this.db, {
      operationId,
    });
    // The attempt's foreign key guarantees its operation; a missing one is a defect, never `live`.
    if (operation === undefined) {
      throw new Error(`attempt ${attemptId} has no Usage operation`);
    }
    return operation;
  }

  /** From now on only this execution may spend from the operation (SP-110). */
  async bindExecution(
    { tx, financeLock }: FundedTransaction,
    operationId: string,
    execution: string,
  ): Promise<void> {
    const bound = await this.usage.operations.bindExecution(tx, financeLock, {
      operationId,
      execution,
    });
    if (bound.status !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.status}`);
    }
  }

  /** The model calls of an attempt, each paid for from its operation (SP-58). */
  fundModelSteps(
    attempt: AttemptSpending,
    invoker: StepInvoker,
    options: FundedStepOptions,
  ): ReturnType<ModelCallService['generateStep']> {
    return this.modelExecution.calls.generateStep(invoker, {
      ...this.identifyCalls(attempt),
      ...options,
    });
  }

  /** Settles the model calls the attempt never saw the end of (SP-64). */
  async settleOpenCalls(
    { tx, financeLock }: FundedTransaction,
    attempt: AttemptSpending,
  ): Promise<void> {
    await this.modelExecution.budget.settleOpenCallsIn(
      tx,
      financeLock,
      this.identifyCalls(attempt),
    );
  }

  /** SP-115: settles every model call an attempt that ends left open, in its own transaction; it sends nothing. */
  async settleLostCalls(
    attempt: AttemptSpending & { readonly attemptId: string },
  ): Promise<void> {
    await this.modelExecution.budget.settleOpenCalls({
      ...this.identifyCalls(attempt),
      traceAttributes: {
        'offscreen.story.id': attempt.storyId,
        'offscreen.story.attempt.id': attempt.attemptId,
      },
    });
  }

  async readDeliverability(
    { tx, financeLock }: FundedTransaction,
    operationId: string,
  ) {
    const { status } = await this.usage.operations.deliverability(
      tx,
      financeLock,
      {
        operationId,
      },
    );
    return status;
  }

  /** Ends the spending; what a refused close means is the caller's to say. */
  async close({ tx, financeLock }: FundedTransaction, close: CloseInput) {
    const { status } = await this.usage.operations.closeOperation(
      tx,
      financeLock,
      close,
    );
    return status;
  }

  /** The story is the scope of its calls' texts, and its lock comes before theirs. */
  private identifyCalls({
    storyId,
    operationId,
    executionRef,
  }: AttemptSpending): Pick<
    ModelCallInput,
    'operationId' | 'execution' | 'scope'
  > {
    return {
      operationId,
      execution: executionRef,
      scope: {
        id: storyId,
        lock: async (tx) => {
          await this.access.lockStory(tx, storyId);
        },
      },
    };
  }
}
