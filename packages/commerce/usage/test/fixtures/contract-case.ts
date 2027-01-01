import { randomUUID } from 'node:crypto';
import type { Db, Tx } from '@offscreen/db';
import type {
  FinanceLock,
  Outcome,
  UsageServices,
} from '../../src/public/composition.index.js';

/** One Usage to hold to the contract. */
export interface ContractSubject {
  readonly db: Db;
  readonly usage: UsageServices;
  /** A new account that may spend what these cases ask for. */
  payer(): Promise<{ readonly userId: string; readonly accountId: string }>;
  setFrozen(accountId: string, frozen: boolean): Promise<void>;
}

/** Begins a case of its own payer. */
export type StartCase = () => Promise<ContractCase>;

export const ROUTE = {
  source: 'llm',
  provider: 'openrouter',
  item: 'model-a',
};
export const IMAGE = { source: 'image', provider: 'fal', item: 'image-a' };
export const ALLOCATIONS = [
  { ...ROUTE, maxMicrousd: 1000n },
  { ...IMAGE, maxMicrousd: 500n },
];
export const EXECUTION = 'exec-1';
export const FUTURE = '2100-01-01T00:00:00.000Z';
export const STORY = '00000000-0000-4000-8000-0000000000c1';

interface Opening {
  readonly maxAttempts?: number;
  readonly taskKey?: string;
  readonly allocations?: typeof ALLOCATIONS;
  readonly bound?: boolean;
}

export function refused(code: string) {
  return { kind: 'refused', code };
}

/** The calls of one operation of 1,000 micro-USD for text and 500 for images. */
export class ContractCase {
  readonly accountId: string;

  constructor(
    readonly subject: ContractSubject,
    readonly payer: { readonly userId: string; readonly accountId: string },
  ) {
    this.accountId = payer.accountId;
  }

  async run<T>(body: (tx: Tx, fin: FinanceLock) => Promise<T>): Promise<T> {
    const { usage, db } = this.subject;
    const result = await usage.finance.financeTransaction(
      db,
      { userId: this.payer.userId },
      body,
    );
    if (result.kind !== 'committed') {
      throw new Error(`the transaction was not committed: ${result.kind}`);
    }
    return result.value;
  }

  open(opening: Opening = {}) {
    return this.run((tx, fin) => this.openIn(tx, fin, opening));
  }

  /** Settles a call and opens an operation in one transaction. */
  settleAndOpen(attemptId: string, outcome: Outcome, opening: Opening) {
    return this.run(async (tx, fin) => {
      await this.subject.usage.settlement.settleAttempt(tx, fin, {
        attemptId,
        outcome,
      });
      return await this.openIn(tx, fin, opening);
    });
  }

  bind(operationId: string, execution = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.bindExecution(tx, fin, {
        operationId,
        execution,
      }),
    );
  }

  /** The id of a new operation, bound unless the case says otherwise. */
  async opened(opening: Opening = {}): Promise<string> {
    const answer = await this.open(opening);
    if (answer.kind !== 'opened') {
      throw new Error(`the operation was not opened: ${answer.kind}`);
    }
    if (opening.bound !== false) {
      await this.bind(answer.operationId);
    }
    return answer.operationId;
  }

  reserve(
    operationId: string,
    attemptKey: string,
    over: {
      readonly amountMicrousd?: bigint;
      readonly source?: string;
      readonly provider?: string;
      readonly item?: string;
      readonly host?: string;
      readonly execution?: string;
      readonly expect?: 'existing';
    } = {},
  ) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.reserveAttempt(tx, fin, {
        operationId,
        execution: EXECUTION,
        attemptKey,
        ...ROUTE,
        amountMicrousd: 100n,
        ...over,
      }),
    );
  }

  async reserved(
    operationId: string,
    attemptKey: string,
    amountMicrousd = 100n,
  ): Promise<string> {
    const answer = await this.reserve(operationId, attemptKey, {
      amountMicrousd,
    });
    if (answer.kind !== 'reserved') {
      throw new Error(`the attempt was not reserved: ${answer.kind}`);
    }
    return answer.attemptId;
  }

  authorize(attemptId: string, execution = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.authorizeAttempt(tx, fin, {
        attemptId,
        execution,
      }),
    );
  }

  async authorized(operationId: string, attemptKey: string): Promise<string> {
    const attemptId = await this.reserved(operationId, attemptKey);
    await this.authorize(attemptId);
    return attemptId;
  }

  release(attemptId: string, notSent?: true, execution = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.releaseAttempt(tx, fin, {
        attemptId,
        execution,
        ...(notSent !== undefined && { notSent }),
      }),
    );
  }

  recordEffect(attemptId: string, effectId: string) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.recordEffect(tx, fin, {
        attemptId,
        effectId,
      }),
    );
  }

  settle(attemptId: string, outcome: Outcome) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.settleAttempt(tx, fin, {
        attemptId,
        outcome,
      }),
    );
  }

  /** The claimed reads of these cases' attempts; other cases may have left some due. */
  async claim(
    attemptIds: readonly string[],
    limit = 100,
    claimSeconds = 60,
    provider = ROUTE.provider,
  ) {
    const claimed = await this.run((tx, fin) =>
      this.subject.usage.settlement.claimReconciliations(tx, fin, {
        provider,
        limit,
        claimSeconds,
      }),
    );
    return claimed.kind === 'claimed'
      ? claimed.attempts.filter((a) => attemptIds.includes(a.attemptId))
      : claimed;
  }

  correct(
    attemptId: string,
    costUsd: string,
    measurements?: Record<string, number>,
  ) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.correctAttempt(tx, fin, {
        attemptId,
        costUsd,
        ...(measurements !== undefined && { measurements }),
      }),
    );
  }

  postpone(attemptId: string, otherIdentity?: true) {
    return this.run((tx, fin) =>
      this.subject.usage.settlement.postponeReconciliation(tx, fin, {
        attemptId,
        ...(otherIdentity !== undefined && { otherIdentity }),
      }),
    );
  }

  /** An attempt settled at an estimate of 0.00008 USD with its own identity. */
  async estimated(operationId: string, attemptKey: string) {
    const attemptId = await this.authorized(operationId, attemptKey);
    const effectId = randomUUID();
    await this.settle(attemptId, {
      costUsd: '0.00008',
      effectId,
      basis: 'estimated',
      measurements: { input_tokens: 7 },
    });
    return { attemptId, effectId };
  }

  close(
    operationId: string,
    outcome: 'delivered' | 'failed',
    execution: string | null = EXECUTION,
  ) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.closeOperation(tx, fin, {
        operationId,
        execution,
        outcome,
      }),
    );
  }

  clearanceOf(operationId: string, attemptKey: string, binding = EXECUTION) {
    return this.run((tx, fin) =>
      this.subject.usage.attempts.readAttemptClearance(tx, fin, {
        operationId,
        attemptKey,
        binding,
      }),
    );
  }

  readDeliverability(operationId: string) {
    return this.run((tx, fin) =>
      this.subject.usage.operations.readDeliverability(tx, fin, {
        operationId,
      }),
    );
  }

  read(operationId: string) {
    return this.subject.usage.reports.findOperation(this.subject.db, {
      operationId,
    });
  }

  /** What the operation settled, reserves, leaves unreserved and holds. */
  async readMoney(operationId: string) {
    const view = await this.read(operationId);
    return (
      view && {
        settled: view.settledMicrousd,
        reserved: view.reservedMicrousd,
        unreserved: view.unreservedMicrousd,
        held: view.heldMicrousd,
      }
    );
  }

  private openIn(
    tx: Tx,
    fin: FinanceLock,
    {
      maxAttempts = 3,
      taskKey = randomUUID(),
      allocations = ALLOCATIONS,
    }: Opening,
  ) {
    return this.subject.usage.operations.openOperation(tx, fin, {
      taskKey,
      mode: 'scripted',
      accountId: this.accountId,
      allocations,
      maxAttempts,
      deadline: FUTURE,
      actorId: 'actor',
      purpose: 'purpose',
      subjectId: STORY,
    });
  }
}
