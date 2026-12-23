import type { Db, Tx } from '@offscreen/db';
import type {
  FinanceLock,
  OpenInput,
  UsageServices,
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

/** Spends a participant's allowance through Usage. */
export class SpendingService {
  constructor(
    private readonly db: Db,
    private readonly usage: UsageServices,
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
  ): Promise<string> {
    const payer = await this.usage.accounts.lockPayer(
      tx,
      financeLock,
      actor.userId,
    );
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
}
