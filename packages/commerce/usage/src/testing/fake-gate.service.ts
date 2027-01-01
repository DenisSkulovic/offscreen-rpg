import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../transaction/finance-lock.state.js';
import type {
  Told,
  ToldAnswers,
  UsageAnswers,
  UsageCallName,
  UsageInputs,
} from './told-answers.state.js';

type LockedCallName = Exclude<
  UsageCallName,
  'financeTransaction' | 'findOperation' | 'checkOpening'
>;

type LockedOperation<K extends LockedCallName> = (
  tx: Tx,
  fin: FinanceLock,
  input: UsageInputs[K],
) => Promise<UsageAnswers[K]>;

/** What every call of the fake passes: it is recorded, and answered as the case told or by the ledger. */
export class FakeGateService {
  constructor(
    private readonly answers: ToldAnswers,
    private readonly onCall: ((name: UsageCallName) => void) | undefined,
  ) {}

  /** Records the call; the told answer that applies, or none. */
  take<K extends UsageCallName>(
    name: K,
    input: UsageInputs[K],
  ): Told<K> | undefined {
    this.onCall?.(name);
    return this.answers.take(name, input);
  }

  /** Records the call and answers it. */
  async answered<K extends UsageCallName>(
    name: K,
    input: UsageInputs[K],
    own: () => UsageAnswers[K],
  ): Promise<UsageAnswers[K]> {
    return await this.resolve(this.take(name, input), input, own);
  }

  /** What a told answer says to `input`; `own` answers when nothing was told. */
  async resolve<K extends UsageCallName>(
    told: Told<K> | undefined,
    input: UsageInputs[K],
    own: () => UsageAnswers[K],
  ): Promise<UsageAnswers[K]> {
    if (told === undefined) {
      return own();
    }
    if (told instanceof Error) {
      throw told;
    }
    return typeof told === 'function' ? await told(input, own) : told;
  }

  /**
   * An operation that runs only inside its own transaction (USG-44), and only while the
   * transaction holds the row of the payer that `findPayer` names (USG-303).
   */
  locked<K extends LockedCallName>(
    name: K,
    own: (input: UsageInputs[K], fin: FinanceLock) => UsageAnswers[K],
    findPayer: (input: UsageInputs[K]) => string | undefined = () => undefined,
  ): LockedOperation<K> {
    return async (
      tx: Tx,
      fin: FinanceLock,
      input: UsageInputs[K],
    ): Promise<UsageAnswers[K]> => {
      fin.assertHolds(tx);
      return await this.answered(name, input, () => {
        const payer = findPayer(input);
        if (payer !== undefined) {
          fin.assertHoldsPayer(payer);
        }
        return own(input, fin);
      });
    };
  }
}
