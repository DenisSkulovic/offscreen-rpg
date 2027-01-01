import type { HeldOperation, Ledger } from './fake-ledger.mapper.js';
import type {
  UsageAnswers,
  UsageCallName,
  UsageInputs,
} from './told-answers.state.js';

/** The answer of each named operation to its input. */
export type Rules<
  K extends Exclude<UsageCallName, 'financeTransaction'> = Exclude<
    UsageCallName,
    'financeTransaction'
  >,
> = {
  readonly [P in K]: (input: UsageInputs[P]) => UsageAnswers[P];
};

/** The ledger a case sees and changes, with its clock and its new ids. */
export class FakeLedgerState {
  constructor(
    private ledger: Ledger,
    readonly now: () => Date,
    readonly newId: () => string,
  ) {}

  get current(): Ledger {
    return this.ledger;
  }

  findOperation(operationId: string): HeldOperation | undefined {
    return this.current.operations.find((op) => op.operationId === operationId);
  }

  /** The account that pays for the attempt. */
  findPayerOfAttempt(attemptId: string): string | undefined {
    return this.current.operations.find(({ attempts }) =>
      attempts.some((attempt) => attempt.attemptId === attemptId),
    )?.accountId;
  }

  addOperation(op: HeldOperation): void {
    const operations = [...this.ledger.operations, op];
    this.ledger = { ...this.ledger, operations };
  }

  setFrozen(frozen: boolean): void {
    this.ledger = { ...this.ledger, frozen };
  }

  /** Goes back to what a transaction that did not commit began with (USG-235). */
  restore(before: Ledger): void {
    this.ledger = before;
  }
}
