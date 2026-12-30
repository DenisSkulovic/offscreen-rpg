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
import { spendingRefusal } from './spending.rules.js';

type HeadroomInput = Parameters<
  UsageServices['operations']['checkHeadroom']
>[1];

/** A transaction that may spend: Usage asks for the lock as proof that it was opened for that. */
export interface FundedTransaction {
  readonly tx: Tx;
  readonly financeLock: FinanceLock;
}

/** What spends for a story, as Usage knows it: an operation and the execution that draws from it. */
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
    switch (result.kind) {
      case 'committed':
        return result.value;
      case 'commit_unknown':
        throw new StoryPlayOutcomeUnknown();
      case 'refused':
        throw new StoryPlayUnavailable(result.code);
      case 'conflict':
        throw new StoryPlayUnavailable('conflict');
    }
  }

  /** The account that pays for what the actor asks; locked before anything else is, so its answer holds. */
  async lockPayer(
    { tx, financeLock }: FundedTransaction,
    actor: Actor,
  ): Promise<string> {
    const payer = await this.usage.accounts.lockPayer(
      tx,
      financeLock,
      actor.userId,
    );
    if (payer.kind !== 'refused') {
      return payer.accountId;
    }
    const refusal = spendingRefusal(payer.code);
    if (refusal === undefined) {
      throw new Error(`Usage refused the payer: ${payer.code}`);
    }
    throw new Refused(refusal);
  }

  /** Sets the requested amount aside from the payer's allowance; returns the Usage operation that holds it. */
  async openOperation(
    { tx, financeLock }: FundedTransaction,
    request: OpenInput,
  ): Promise<string> {
    const opened = await this.usage.operations.openOperation(
      tx,
      financeLock,
      request,
    );
    if (opened.kind === 'refused') {
      const refusal = spendingRefusal(opened.code);
      if (refusal === undefined) {
        throw new Error(`Usage refused the operation: ${opened.code}`);
      }
      throw new Refused(refusal);
    }
    if (opened.kind !== 'opened') {
      throw new Error(`unexpected operation outcome: ${opened.kind}`);
    }
    return opened.operationId;
  }

  /**
   * Why opening an operation for the actor would be refused now, by a read that needs no
   * transaction and takes no lock (SP-404).
   */
  async findFundsRefusal(
    actor: Actor,
    request: Pick<HeadroomInput, 'mode' | 'allocations'>,
  ): Promise<Refusal | undefined> {
    const headroom = await this.usage.operations.checkHeadroom(this.db, {
      userId: actor.userId,
      ...request,
    });
    if (headroom.kind === 'ok') {
      return undefined;
    }
    const refusal = spendingRefusal(headroom.code);
    if (refusal === undefined) {
      throw new Error(`Usage refused the headroom check: ${headroom.code}`);
    }
    return refusal;
  }

  /** For work nobody waits to be refused: what did not commit is an error, in the caller's words. */
  async inCommittedTransaction<T>(
    work: (funding: FundedTransaction) => Promise<T>,
    describeFailure: (
      kind: Exclude<FinanceResult<T>['kind'], 'committed'>,
    ) => string,
  ): Promise<T> {
    const result = await this.usage.finance.financeTransaction(
      this.db,
      (tx, financeLock) => work({ tx, financeLock }),
    );
    if (result.kind !== 'committed') {
      throw new Error(describeFailure(result.kind));
    }
    return result.value;
  }

  async readOperation(attemptId: string, operationId: string) {
    const operation = await this.usage.reports.findOperation(this.db, {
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
    if (bound.kind !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.kind}`);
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

  /** One model call paid for from the operation, apart from a turn (SP-350). */
  async callModel(
    spender: AttemptSpending,
    invoker: StepInvoker,
    call: Omit<ModelCallInput, 'operationId' | 'execution' | 'scope'>,
  ): ReturnType<ModelCallService['runModelCall']> {
    return await this.modelExecution.calls.runModelCall(invoker, {
      ...this.identifyCalls(spender),
      ...call,
    });
  }

  /** Settles the model calls the attempt never saw the end of (SP-299). */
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
    const { kind } = await this.usage.operations.readDeliverability(
      tx,
      financeLock,
      {
        operationId,
      },
    );
    return kind;
  }

  /** Ends the spending; what a refused close means is the caller's to say. */
  async close({ tx, financeLock }: FundedTransaction, close: CloseInput) {
    const { kind } = await this.usage.operations.closeOperation(
      tx,
      financeLock,
      close,
    );
    return kind;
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
