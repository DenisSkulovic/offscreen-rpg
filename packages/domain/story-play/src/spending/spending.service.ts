import type { Db, Tx } from '@offscreen/db';
import type {
  FinanceLock,
  OpenInput,
  UsageOperations,
} from '@offscreen/usage/composition';
import {
  Refused,
  StoryPlayOutcomeUnknown,
  StoryPlayUnavailable,
} from '../story-play.errors.js';
import type { Actor, Refusal } from '../story-play.types.js';
import { spendingRefusal } from './spending.rules.js';

/** A transaction that may spend: Usage asks for the lock as proof that it was opened for that. */
export interface FundedTransaction {
  readonly tx: Tx;
  readonly financeLock: FinanceLock;
}

/** Work that may spend at most what it names; who pays is found from the actor. */
export type SpendingRequest = Omit<OpenInput, 'accountId' | 'actorId'>;

/** Spends a participant's allowance through Usage. */
export class SpendingService {
  constructor(
    private readonly db: Db,
    private readonly usage: UsageOperations,
  ) {}

  /** Saves all of the work or none of it: a thrown refusal rolls it back and is the answer. */
  async inTransaction<T>(
    work: (funding: FundedTransaction) => Promise<T>,
  ): Promise<T | Refusal> {
    let result;
    try {
      result = await this.usage.financeTransaction(this.db, (tx, financeLock) =>
        work({ tx, financeLock }),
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

  /** Sets the requested amount aside from the actor's allowance; returns the Usage operation that holds it. */
  async openOperation(
    funding: FundedTransaction,
    actor: Actor,
    request: SpendingRequest,
  ): Promise<string> {
    const { tx, financeLock } = funding;
    const accountId = await this.lockPayer(funding, actor);
    const opened = await this.usage.openOperation(tx, financeLock, {
      ...request,
      accountId,
      actorId: actor.userId,
    });
    if (opened.status === 'denied') {
      const refusal = spendingRefusal(opened.reason);
      if (refusal === undefined) {
        throw new Error(`Usage refused the operation: ${opened.reason}`);
      }
      throw new Refused(refusal);
    }
    if (opened.status !== 'opened') {
      throw new Error(`unexpected operation outcome: ${opened.status}`);
    }
    return opened.operationId;
  }

  private async lockPayer(
    { tx, financeLock }: FundedTransaction,
    actor: Actor,
  ): Promise<string> {
    const payer = await this.usage.lockPayer(tx, financeLock, actor.userId);
    if (payer.status !== 'denied') {
      return payer.accountId;
    }
    const refusal =
      payer.reason === 'payer_missing'
        ? spendingRefusal(payer.reason)
        : undefined;
    if (refusal === undefined) {
      throw new Error(`Usage refused the payer: ${payer.reason}`);
    }
    throw new Refused(refusal);
  }
}
