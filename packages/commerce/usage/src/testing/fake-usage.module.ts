import { randomUUID } from 'node:crypto';
import { after } from 'node:test';
import { FinanceTransactionService } from '../finance/finance-transaction.service.js';
import type { OperationView } from '../reading/operation-view.types.js';
import type { UsageServices } from '../usage-services.types.js';
import { FakeAdmissionService } from './fake-admission.service.js';
import { FakeAttemptService } from './fake-attempt.service.js';
import { FakeGateService } from './fake-gate.service.js';
import { operationOf, type SeededOperation } from './fake-ledger.mapper.js';
import { FakeLedgerState } from './fake-ledger.state.js';
import { FakeOperationService } from './fake-operation.service.js';
import { FakeReconciliationService } from './fake-reconciliation.service.js';
import { FakeSettlementService } from './fake-settlement.service.js';
import { FakeTransactionService } from './fake-transaction.service.js';
import {
  ToldAnswers,
  type Told,
  type UsageCall,
  type UsageCallName,
  type UsageInputs,
} from './told-answers.state.js';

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
  readonly services: UsageServices;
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

/** Usage's services: what the case told, else what the rules say of the ledger. */
function createFakeServices(
  ledger: FakeLedgerState,
  gate: FakeGateService,
  finance: UsageServices['finance'],
): UsageServices {
  const admissions = new FakeAdmissionService(ledger);
  const operations = new FakeOperationService(ledger);
  const attempts = new FakeAttemptService(ledger);
  const settlements = new FakeSettlementService(ledger);
  const reconciliations = new FakeReconciliationService(ledger);
  return {
    finance,
    payers: { lockPayer: gate.locked('lockPayer', admissions.lockPayer) },
    admission: {
      openOperation: gate.locked('openOperation', admissions.openOperation),
    },
    operations: {
      bindExecution: gate.locked('bindExecution', operations.bindExecution),
      closeOperation: gate.locked('closeOperation', operations.closeOperation),
    },
    attempts: {
      reserveAttempt: gate.locked('reserveAttempt', attempts.reserveAttempt),
      authorizeAttempt: gate.locked(
        'authorizeAttempt',
        attempts.authorizeAttempt,
      ),
      releaseAttempt: gate.locked('releaseAttempt', attempts.releaseAttempt),
    },
    settlement: {
      recordEffect: gate.locked('recordEffect', settlements.recordEffect),
      settleAttempt: gate.locked('settleAttempt', settlements.settleAttempt),
    },
    reconciliation: {
      claimReconciliations: gate.locked(
        'claimReconciliations',
        reconciliations.claimReconciliations,
      ),
      correctAttempt: gate.locked(
        'correctAttempt',
        reconciliations.correctAttempt,
      ),
      postponeReconciliation: gate.locked(
        'postponeReconciliation',
        reconciliations.postponeReconciliation,
      ),
    },
    clearance: {
      deliverability: gate.locked('deliverability', operations.deliverability),
      attemptClearance: gate.locked(
        'attemptClearance',
        operations.attemptClearance,
      ),
    },
    reads: {
      readOperation: (_db, by) =>
        gate.answered('readOperation', by, () => operations.readOperation(by)),
    },
  };
}

/**
 * Usage in memory, for the unit tests of its consumers (USG-72). It keeps its accounts, operations
 * and attempts as the real one promises, over the case's own database: a transaction that fails or
 * is not committed there leaves nothing here either. It has no limits: tell `openOperation` to
 * refuse with one.
 */
export function fakeUsage(options: FakeUsageOptions = {}): FakeUsage {
  const ledger = new FakeLedgerState(
    {
      accounts: [...(options.accounts ?? [])],
      operations: (options.operations ?? []).map(operationOf),
      frozen: false,
    },
    options.now ?? (() => new Date(0)),
    options.newId ?? randomUUID,
  );
  const answers = new ToldAnswers();
  // Inside a test this is that test's own hook; at the top of a file, the file's.
  after(() => {
    answers.verify();
  });
  const views = new FakeOperationService(ledger);
  const gate = new FakeGateService(answers, options.onCall);
  const finance = new FakeTransactionService(
    gate,
    ledger,
    new FinanceTransactionService({ takeLock: () => Promise.resolve() }),
  );
  return {
    services: createFakeServices(ledger, gate, finance),
    answer: (name, told, times) => {
      answers.tell(name, told, times);
    },
    setFrozen: (frozen) => {
      ledger.current.frozen = frozen;
    },
    calls: answers.calls,
    inputsOf: (name) => answers.inputsOf(name),
    operation: (operationId) => views.readOperation({ operationId }),
  };
}
