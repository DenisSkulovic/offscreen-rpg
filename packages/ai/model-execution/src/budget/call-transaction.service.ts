import { readDatabaseFailure } from '@offscreen/db';
import type { Db, Tx } from '@offscreen/db';
import type {
  FinanceLock,
  FinanceResult,
  NamedPayer,
  UsageServices,
} from '@offscreen/usage/composition';
import { ModelCallUnacknowledged } from '../record/model-call.errors.js';
import {
  isRepeatableError,
  isRepeatableResult,
  toFailureKind,
  toRefusalCause,
} from './settlement-repeat.rules.js';
import type { SettlementRepeatState } from './settlement-repeat.state.js';

export type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

/** What a finance transaction is for, and the operation whose payer it changes. */
interface Step {
  readonly what: string;
  readonly operationId: string;
}

type Tried<T> =
  | { readonly committed: true; readonly value: T }
  | {
      readonly committed: false;
      readonly failure: string | undefined;
      readonly repeatable: boolean;
      readonly cause: unknown;
    };

/**
 * The finance transactions of a call, each for the payer of the call's operation (MEX-6): one that
 * has to commit, and one that is tried again while the database is briefly gone.
 */
export class CallTransactionService {
  constructor(
    private readonly db: Db,
    private readonly finance: UsageServices['finance'],
  ) {}

  /** The committed value, or the throw that asks for a rerun (MEX-20). */
  async commit<T>(
    what: string,
    { operationId }: Pick<Step, 'operationId'>,
    body: Body<T>,
  ): Promise<T> {
    const result = await this.run({ operationId }, body);
    if (result.kind !== 'committed') {
      throw new ModelCallUnacknowledged(what, toRefusalCause(result));
    }
    return result.value;
  }

  /**
   * The committed value, tried again while `repeat` allows and a try can succeed (MEX-109, MEX-210),
   * with no transaction open in between (MEX-213). The body reads before it writes (MEX-110).
   */
  async commitRepeating<T>(
    { what, operationId }: Step,
    body: Body<T>,
    repeat: Pick<SettlementRepeatState, 'waitForNextTry'>,
    ended: (
      tries: number,
      failure: string | undefined,
      stored: boolean,
    ) => void = () => undefined,
  ): Promise<T> {
    let failure: string | undefined;
    for (let tries = 1; ; tries += 1) {
      const tried = await this.tryCommit(operationId, body);
      if (tried.committed) {
        if (tries > 1) {
          ended(tries, failure, true);
        }
        return tried.value;
      }
      failure = tried.failure;
      if (tried.repeatable && (await repeat.waitForNextTry())) {
        continue;
      }
      // Anything but a database failure is a defect, and goes on as it is.
      if (failure === undefined) {
        throw tried.cause;
      }
      ended(tries, failure, false);
      throw new ModelCallUnacknowledged(what, tried.cause);
    }
  }

  /** One try of `commitRepeating`: its value, or its failure and whether that may pass. */
  private async tryCommit<T>(
    operationId: string,
    body: Body<T>,
  ): Promise<Tried<T>> {
    let thrown: unknown;
    const watched: Body<T> = async (tx, fin) => {
      // Usage may begin the body again (USG-304).
      thrown = undefined;
      try {
        return await body(tx, fin);
      } catch (error) {
        thrown = error;
        throw error;
      }
    };
    let result: FinanceResult<T>;
    try {
      result = await this.run({ operationId }, watched);
    } catch (error) {
      return {
        committed: false,
        failure: readDatabaseFailure(error)?.kind,
        repeatable: isRepeatableError(error),
        cause: error,
      };
    }
    if (result.kind === 'committed') {
      return { committed: true, value: result.value };
    }
    return {
      committed: false,
      failure: toFailureKind(result),
      repeatable: isRepeatableResult(result),
      // The body's own error names its statement; what Usage met itself, only its kind or its lock.
      cause: thrown ?? toRefusalCause(result),
    };
  }

  /** One finance transaction; how it ended is the caller's to judge. */
  async run<T>(payer: NamedPayer, body: Body<T>): Promise<FinanceResult<T>> {
    return await this.finance.financeTransaction(this.db, payer, body);
  }
}
