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
    public current: Ledger,
    readonly now: () => Date,
    readonly newId: () => string,
  ) {}

  findOperation(operationId: string): HeldOperation | undefined {
    return this.current.operations.find((op) => op.operationId === operationId);
  }
}
