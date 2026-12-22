import { randomUUID } from 'node:crypto';
import { after } from 'node:test';
import type { UsageOperations } from '../composition/operations.js';
import type { Db, Executor, Tx } from '@offscreen/db';
import type { OperationView } from '../reads.js';
import {
  assertActive,
  denied,
  financeTransactionUnder,
  type FinanceLock,
  type FinanceResult,
} from '../transaction.js';
import {
  operationOf,
  type Ledger,
  type SeededOperation,
} from './fake-ledger.js';
import { fakeRules } from './fake-operations.js';
import type { Rules } from './fake-rules.js';
import {
  ToldAnswers,
  type Told,
  type UsageAnswers,
  type UsageCall,
  type UsageCallName,
  type UsageInputs,
} from './told-answers.js';

export interface FakeUsageOptions {
  readonly accounts?: readonly {
    readonly userId: string;
    readonly accountId: string;
  }[];
  readonly operations?: readonly SeededOperation[];
  /** The time deadlines are judged at; without it none has passed. */
  readonly now?: () => Date;
  /** The ids of what Usage creates; random without it. */
  readonly newId?: () => string;
  /** Told of each call as it is made, to order it among a case's own events. */
  readonly onCall?: (name: UsageCallName) => void;
}

export interface FakeUsage {
  /** What the consumer under test takes as its `usage`. */
  readonly operations: UsageOperations;
  /**
   * Tells what `name` answers instead of what the ledger says: `times` times, or from now on. An
   * answer that is never asked for fails the case.
   */
  answer<K extends UsageCallName>(name: K, told: Told<K>, times?: number): void;
  /** Whether an operator has frozen spending. */
  setFrozen(frozen: boolean): void;
  /** Every call in order, a transaction before the calls made in it. */
  readonly calls: readonly UsageCall[];
  inputsOf<K extends UsageCallName>(name: K): readonly UsageInputs[K][];
  /** The operation as it stands now. */
  operation(operationId: string): OperationView | undefined;
}

/** What a told answer says to `input`. */
async function resolve<K extends UsageCallName>(
  told: Told<K>,
  input: UsageInputs[K],
  own: () => UsageAnswers[K],
): Promise<UsageAnswers[K]> {
  if (told instanceof Error) {
    throw told;
  }
  return typeof told === 'function' ? await told(input, own) : told;
}

/** The ledger a case sees and changes; each transaction that does not commit restores it. */
interface LedgerState {
  current: Ledger;
}

/** Usage's lock: one transaction after another, each leaving nothing unless it commits. */
function transactionsOver(ledger: LedgerState) {
  let last: Promise<unknown> = Promise.resolve();
  async function transaction<T>(
    db: Db,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<FinanceResult<T>> {
    const before = structuredClone(ledger.current);
    let committed = false;
    try {
      const result = await financeTransactionUnder(
        () => Promise.resolve(),
        db,
        body,
      );
      committed = result.status === 'committed';
      return result;
    } finally {
      if (!committed) {
        ledger.current = before;
      }
    }
  }
  return <T>(
    db: Db,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<FinanceResult<T>> => {
    const run = last.then(() => transaction(db, body));
    last = run.catch(() => undefined);
    return run;
  };
}

type Asked = <K extends UsageCallName>(
  name: K,
  input: UsageInputs[K],
) => Told<K> | undefined;

/** Usage's operations: what the case told, else what the rules say of the ledger. */
function operationsOver(
  ledger: LedgerState,
  rules: Rules,
  asked: Asked,
): UsageOperations {
  const transaction = transactionsOver(ledger);
  const answered = async <K extends UsageCallName>(
    name: K,
    input: UsageInputs[K],
    own: () => UsageAnswers[K],
  ): Promise<UsageAnswers[K]> => {
    const told = asked(name, input);
    return told === undefined ? own() : resolve(told, input, own);
  };
  /** An operation that runs only inside its own transaction (USG-45). */
  const locked =
    <K extends Exclude<UsageCallName, 'financeTransaction' | 'readOperation'>>(
      name: K,
      rule: (input: UsageInputs[K]) => UsageAnswers[K],
    ) =>
    async (
      tx: Tx,
      fin: FinanceLock,
      input: UsageInputs[K],
    ): Promise<UsageAnswers[K]> => {
      assertActive(fin, tx);
      return answered(name, input, () => rule(input));
    };
  return {
    financeTransaction: async (db, body) => {
      const told = asked('financeTransaction', undefined);
      return told === undefined
        ? transaction(db, body)
        : resolve(told, undefined, () => denied('busy'));
    },
    lockPayer: locked('lockPayer', rules.lockPayer),
    openOperation: locked('openOperation', rules.openOperation),
    bindExecution: locked('bindExecution', rules.bindExecution),
    closeOperation: locked('closeOperation', rules.closeOperation),
    deliverability: locked('deliverability', rules.deliverability),
    attemptClearance: locked('attemptClearance', rules.attemptClearance),
    reserveAttempt: locked('reserveAttempt', rules.reserveAttempt),
    authorizeAttempt: locked('authorizeAttempt', rules.authorizeAttempt),
    releaseAttempt: locked('releaseAttempt', rules.releaseAttempt),
    settleAttempt: locked('settleAttempt', rules.settleAttempt),
    readOperation: (_db: Executor, by) =>
      answered('readOperation', by, () => rules.readOperation(by)),
  };
}

/**
 * Usage in memory, for the unit tests of its consumers (USG-72). It keeps its accounts, operations
 * and attempts as the real one promises, over the case's own database: a transaction that fails or
 * is not committed there leaves nothing here either. It has no limits: tell `openOperation` to
 * refuse with one.
 */
export function fakeUsage(options: FakeUsageOptions = {}): FakeUsage {
  const ledger: LedgerState = {
    current: {
      accounts: [...(options.accounts ?? [])],
      operations: (options.operations ?? []).map(operationOf),
      frozen: false,
    },
  };
  const answers = new ToldAnswers();
  // Inside a test this is that test's own hook; at the top of a file, the file's.
  after(() => {
    answers.verify();
  });
  const rules = fakeRules({
    ledger: () => ledger.current,
    now: options.now ?? (() => new Date(0)),
    newId: options.newId ?? randomUUID,
  });
  return {
    operations: operationsOver(ledger, rules, (name, input) => {
      options.onCall?.(name);
      return answers.take(name, input);
    }),
    answer: (name, told, times) => {
      answers.tell(name, told, times);
    },
    setFrozen: (frozen) => {
      ledger.current.frozen = frozen;
    },
    calls: answers.calls,
    inputsOf: (name) => answers.inputsOf(name),
    operation: (operationId) => rules.readOperation({ operationId }),
  };
}
