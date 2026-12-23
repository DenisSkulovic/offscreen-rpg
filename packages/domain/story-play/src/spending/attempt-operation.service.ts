import type { Db } from '@offscreen/db';
import type {
  ModelCallInput,
  ModelExecutionServices,
  StepInvoker,
  ModelCallService,
  StepSource,
} from '@offscreen/model-execution';
import type { StoryReadingService } from '@offscreen/stories';
import type {
  CloseInput,
  FinanceResult,
  UsageServices,
} from '@offscreen/usage/composition';
import type { FundedTransaction } from './spending.service.js';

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

/** Spends the money set aside for an attempt: its model calls, what they left open, and its close. */
export class AttemptOperationService {
  constructor(
    private readonly db: Db,
    private readonly usage: UsageServices,
    private readonly models: Pick<ModelExecutionServices, 'calls' | 'budget'>,
    private readonly stories: Pick<StoryReadingService, 'lockRoot'>,
  ) {}

  /** For work nobody waits to be refused: what did not commit is an error, in the caller's words. */
  async inTransaction<T>(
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

  async read(attemptId: string, operationId: string) {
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
    return this.models.calls.generateStep(invoker, {
      ...this.identifyCalls(attempt),
      ...options,
    });
  }

  /** Settles the model calls the attempt never saw the end of (SP-64). */
  async settleOpenCalls(
    { tx, financeLock }: FundedTransaction,
    attempt: AttemptSpending,
  ): Promise<void> {
    await this.models.budget.settleOpenCallsIn(
      tx,
      financeLock,
      this.identifyCalls(attempt),
    );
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
          await this.stories.lockRoot(tx, storyId);
        },
      },
    };
  }
}
