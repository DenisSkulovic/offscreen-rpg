import { randomUUID } from 'node:crypto';
import { atCaseEnd } from '@offscreen/config/case-end';
import { FinanceTransactionService } from '../transaction/finance-transaction.service.js';
import type { OperationView } from '../reports/usage-report.types.js';
import type { UsageServices } from '../usage-services.types.js';
import { FakeAccountService } from './fake-account.service.js';
import { FakeAttemptService } from './fake-attempt.service.js';
import { FakeGateService } from './fake-gate.service.js';
import { buildHeldOperation } from './fake-ledger.mapper.js';
import type { SeededOperation } from './fake-ledger.mapper.js';
import { FakeLedgerState } from './fake-ledger.state.js';
import { FakeOperationService } from './fake-operation.service.js';
import { FakeReportService } from './fake-report.service.js';
import { FakeSettlementService } from './fake-settlement.service.js';
import { FakeTransactionService } from './fake-transaction.service.js';
import { ToldAnswers } from './told-answers.state.js';
import type {
  Told,
  UsageCall,
  UsageCallName,
  UsageInputs,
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
  readonly answer: <K extends UsageCallName>(
    name: K,
    told: Told<K>,
    times?: number,
  ) => void;
  /** Whether an operator has frozen spending. */
  readonly setFrozen: (frozen: boolean) => void;
  /** Every call in order, a transaction before the calls made in it. */
  readonly calls: readonly UsageCall[];
  readonly inputsOf: <K extends UsageCallName>(
    name: K,
  ) => readonly UsageInputs[K][];
  /** The operation as it stands now. */
  readonly operation: (operationId: string) => OperationView | undefined;
}

/**
 * Usage in memory, for the unit tests of its consumers (USG-72). It keeps its accounts, operations
 * and attempts as the real one promises, over the case's own database: a transaction that fails or
 * is not committed there leaves nothing here either. It has no limits: tell `openOperation` to
 * refuse with one (USG-239).
 */
export function fakeUsage(options: FakeUsageOptions = {}): FakeUsage {
  const ledger = new FakeLedgerState(
    {
      accounts: options.accounts ?? [],
      operations: (options.operations ?? []).map(buildHeldOperation),
      frozen: false,
    },
    options.now ?? (() => new Date(0)),
    options.newId ?? randomUUID,
  );
  const answers = new ToldAnswers();
  atCaseEnd(() => {
    answers.verify();
  });
  const reports = new FakeReportService(ledger);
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
      ledger.setFrozen(frozen);
    },
    calls: answers.calls,
    inputsOf: (name) => answers.listInputs(name),
    operation: (operationId) => reports.findOperation({ operationId }),
  };
}

/** Usage's services: what the case told, else what the rules say of the ledger. */
function createFakeServices(
  ledger: FakeLedgerState,
  gate: FakeGateService,
  finance: UsageServices['finance'],
): UsageServices {
  const accounts = new FakeAccountService(ledger);
  const operations = new FakeOperationService(ledger);
  const attempts = new FakeAttemptService(ledger);
  const settlement = new FakeSettlementService(ledger);
  const reports = new FakeReportService(ledger);
  return {
    finance,
    accounts: { lockPayer: gate.locked('lockPayer', accounts.lockPayer) },
    operations: {
      openOperation: gate.locked('openOperation', operations.openOperation),
      checkHeadroom: (_db, input) =>
        gate.answered('checkHeadroom', input, () =>
          operations.checkHeadroom(input),
        ),
      bindExecution: gate.locked('bindExecution', operations.bindExecution),
      closeOperation: gate.locked('closeOperation', operations.closeOperation),
      readDeliverability: gate.locked(
        'readDeliverability',
        operations.readDeliverability,
      ),
    },
    attempts: {
      reserveAttempt: gate.locked('reserveAttempt', attempts.reserveAttempt),
      authorizeAttempt: gate.locked(
        'authorizeAttempt',
        attempts.authorizeAttempt,
      ),
      releaseAttempt: gate.locked('releaseAttempt', attempts.releaseAttempt),
      readAttemptClearance: gate.locked(
        'readAttemptClearance',
        attempts.readAttemptClearance,
      ),
    },
    settlement: {
      recordEffect: gate.locked('recordEffect', settlement.recordEffect),
      settleAttempt: gate.locked('settleAttempt', settlement.settleAttempt),
      claimReconciliations: gate.locked(
        'claimReconciliations',
        settlement.claimReconciliations,
      ),
      correctAttempt: gate.locked('correctAttempt', settlement.correctAttempt),
      postponeReconciliation: gate.locked(
        'postponeReconciliation',
        settlement.postponeReconciliation,
      ),
    },
    reports: {
      findOperation: (_db, by) =>
        gate.answered('findOperation', by, () => reports.findOperation(by)),
    },
  };
}
