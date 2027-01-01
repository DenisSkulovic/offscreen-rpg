import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { AccountRepository } from '../../src/allowance/accounts/account.repository.js';
import { AccountService } from '../../src/allowance/accounts/account.service.js';
import { LimitRepository } from '../../src/allowance/limits/limit.repository.js';
import { LimitService } from '../../src/allowance/limits/limit.service.js';
import { MeterRepository } from '../../src/allowance/meters/meter.repository.js';
import { DatabaseClockRepository } from '../../src/db/database-clock.repository.js';
import { AttemptRepository } from '../../src/spending/attempts/attempt.repository.js';
import type { AttemptService } from '../../src/spending/attempts/attempt.service.js';
import type {
  AttemptClearanceInput,
  AttemptInput,
  ReleaseInput,
  ReserveInput,
} from '../../src/spending/attempts/attempt.schema.js';
import { AllocationRepository } from '../../src/spending/operations/allocation.repository.js';
import { OperationRepository } from '../../src/spending/operations/operation.repository.js';
import type { OperationService } from '../../src/spending/operations/operation.service.js';
import type {
  BindInput,
  CloseInput,
  DeliverabilityInput,
  CheckOpeningInput,
  OpenInput,
} from '../../src/spending/operations/operation.schema.js';
import { SettlementRepository } from '../../src/spending/settlement/settlement.repository.js';
import type { SettlementService } from '../../src/spending/settlement/settlement.service.js';
import type {
  ClaimInput,
  CorrectInput,
  EffectInput,
  Outcome,
  PostponeInput,
} from '../../src/spending/settlement/settlement.schema.js';
import { FinanceLockRepository } from '../../src/transaction/finance-lock.repository.js';
import {
  ACCOUNT,
  ATTEMPT,
  DEADLINE,
  EXECUTION,
  OPERATION,
  ROUTE,
} from './scripted-ledger.js';
import { LOCK_IN_BODY } from './under-lock.js';
import type { underLock } from './under-lock.js';
import { listWrites } from './written-rows.js';
import type { WrittenRow } from './written-rows.js';

/** The methods of each spending service, called under a lock with an input a case changes. */

interface Called<Service> {
  readonly service: Service;
  readonly db: Db;
  /** `underLock`, or `afterLock` for a transaction that has ended. */
  readonly lock: typeof underLock;
}

/** The scripted database of a case, and what was written to it. */
export function openLedger(script: readonly ExpectedStatement[]) {
  const { db, queries, statements } = scriptedDatabase([
    ...script,
    ...LOCK_IN_BODY,
  ]);
  return {
    db,
    queries,
    writes: () => listWrites(queries()).map(omitEntryId),
    lastStatement: () => statements.at(-1)?.text,
  };
}

const OWN = { attemptId: ATTEMPT, execution: EXECUTION };
const ALLOCATIONS = [{ ...ROUTE, maxMicrousd: 1000n }];
const CHECK: CheckOpeningInput = {
  userId: 'user-1',
  mode: 'scripted',
  purpose: 'opening',
  routes: [ROUTE],
};
const OPENING: OpenInput = {
  accountId: ACCOUNT,
  mode: 'scripted',
  allocations: ALLOCATIONS,
  taskKey: 'task-1',
  maxAttempts: 3,
  deadline: DEADLINE,
  actorId: 'actor',
  purpose: 'opening',
  subjectId: null,
};
const RESERVATION: ReserveInput = {
  operationId: OPERATION,
  execution: EXECUTION,
  attemptKey: 'call-1',
  ...ROUTE,
  amountMicrousd: 200n,
};

/** The service over its real repositories and services: only the database is a case's own. */
export function makeOperationParts(): ConstructorParameters<
  typeof OperationService
> {
  const accounts = new AccountRepository();
  const clock = new DatabaseClockRepository();
  const locks = new FinanceLockRepository();
  return [
    new OperationRepository(),
    new AllocationRepository(),
    new AccountService(accounts, locks),
    new LimitService(
      new LimitRepository(),
      new MeterRepository(),
      accounts,
      clock,
      locks,
    ),
    clock,
  ];
}

/** Nothing names a line of the settlement record by its fresh id. */
function omitEntryId({ write, row }: WrittenRow): WrittenRow {
  const { id, ...named } = row;
  return write === 'insert usage_settlement' && id !== undefined
    ? { write, row: named }
    : { write, row };
}

export function callOperations({
  service,
  db,
  lock,
}: Called<OperationService>) {
  return {
    openOperation: (changes: Partial<OpenInput> = {}) =>
      lock(db, (tx, fin) =>
        service.openOperation(tx, fin, { ...OPENING, ...changes }),
      ),
    checkOpening: (changes: Partial<CheckOpeningInput> = {}) =>
      service.checkOpening(db, { ...CHECK, ...changes }),
    bindExecution: (changes: Partial<BindInput> = {}) =>
      lock(db, (tx, fin) =>
        service.bindExecution(tx, fin, {
          operationId: OPERATION,
          execution: EXECUTION,
          ...changes,
        }),
      ),
    closeOperation: (changes: Partial<CloseInput> = {}) =>
      lock(db, (tx, fin) =>
        service.closeOperation(tx, fin, {
          operationId: OPERATION,
          execution: EXECUTION,
          outcome: 'failed',
          ...changes,
        }),
      ),
    readDeliverability: (changes: Partial<DeliverabilityInput> = {}) =>
      lock(db, (tx, fin) =>
        service.readDeliverability(tx, fin, {
          operationId: OPERATION,
          ...changes,
        }),
      ),
  };
}

export function callAttempts({ service, db, lock }: Called<AttemptService>) {
  return {
    reserveAttempt: (changes: Partial<ReserveInput> = {}) =>
      lock(db, (tx, fin) =>
        service.reserveAttempt(tx, fin, { ...RESERVATION, ...changes }),
      ),
    authorizeAttempt: (changes: Partial<AttemptInput> = {}) =>
      lock(db, (tx, fin) =>
        service.authorizeAttempt(tx, fin, { ...OWN, ...changes }),
      ),
    releaseAttempt: (changes: Partial<ReleaseInput> = {}) =>
      lock(db, (tx, fin) =>
        service.releaseAttempt(tx, fin, { ...OWN, ...changes }),
      ),
    readAttemptClearance: (changes: Partial<AttemptClearanceInput> = {}) =>
      lock(db, (tx, fin) =>
        service.readAttemptClearance(tx, fin, {
          operationId: OPERATION,
          attemptKey: 'call-1',
          binding: EXECUTION,
          ...changes,
        }),
      ),
  };
}

export function makeSettlementParts(): ConstructorParameters<
  typeof SettlementService
> {
  return [
    new SettlementRepository(),
    new AttemptRepository(),
    new OperationRepository(),
    new AllocationRepository(),
    new DatabaseClockRepository(),
  ];
}

export function callSettlement({
  service,
  db,
  lock,
}: Called<SettlementService>) {
  return {
    recordEffect: (changes: Partial<EffectInput> = {}) =>
      lock(db, (tx, fin) =>
        service.recordEffect(tx, fin, {
          attemptId: ATTEMPT,
          effectId: 'gen-1',
          ...changes,
        }),
      ),
    settleAttempt: (outcome: Partial<Outcome> = {}) =>
      lock(db, (tx, fin) =>
        service.settleAttempt(tx, fin, {
          attemptId: ATTEMPT,
          outcome: { costUsd: '0.00015', effectId: 'gen-1', ...outcome },
        }),
      ),
    claimReconciliations: (changes: Partial<ClaimInput> = {}) =>
      lock(db, (tx, fin) =>
        service.claimReconciliations(tx, fin, {
          provider: ROUTE.provider,
          limit: 10,
          claimSeconds: 60,
          ...changes,
        }),
      ),
    correctAttempt: (changes: Partial<CorrectInput> = {}) =>
      lock(db, (tx, fin) =>
        service.correctAttempt(tx, fin, {
          attemptId: ATTEMPT,
          costUsd: '0.00015',
          ...changes,
        }),
      ),
    postponeReconciliation: (changes: Partial<PostponeInput> = {}) =>
      lock(db, (tx, fin) =>
        service.postponeReconciliation(tx, fin, {
          attemptId: ATTEMPT,
          ...changes,
        }),
      ),
  };
}
