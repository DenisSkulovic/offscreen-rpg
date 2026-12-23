import type { Db, Tx } from '@offscreen/db';
import type {
  FinanceLock,
  FinanceResult,
  UsageServices,
} from '@offscreen/usage/composition';
import { ModelCallUnacknowledged } from '../model-call/model-call.errors.js';

/** The tries of a finance transaction that must not be left to a rerun (MEX-13). */
const BUSY_TRIES = 5;

type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

/** The finance transactions of model calls, and what their answers mean. */
export class ModelFinanceService {
  constructor(
    private readonly db: Db,
    private readonly finance: UsageServices['finance'],
  ) {}

  transaction<T>(body: Body<T>): Promise<FinanceResult<T>> {
    return this.finance.financeTransaction(this.db, body);
  }

  /** The committed value, or the throw that asks for a rerun (MEX-20). */
  async commit<T>(what: string, body: Body<T>): Promise<T> {
    return this.requireCommitted(await this.transaction(body), what);
  }

  /**
   * As `commit`, tried again while the transaction is refused as `busy`: its body never ran, and each
   * try waits for Usage's lock itself. An unacknowledged commit is answered as it is.
   */
  async commitWhenFree<T>(what: string, body: Body<T>): Promise<T> {
    let result = await this.transaction(body);
    for (
      let tried = 1;
      tried < BUSY_TRIES &&
      result.status === 'denied' &&
      result.reason === 'busy';
      tried += 1
    ) {
      result = await this.transaction(body);
    }
    return this.requireCommitted(result, what);
  }

  private requireCommitted<T>(result: FinanceResult<T>, what: string): T {
    if (result.status === 'committed') {
      return result.value;
    }
    throw new ModelCallUnacknowledged(what);
  }
}
