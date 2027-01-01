// Specification: each change of an operation or an attempt refuses to run for a payer whose row its
// transaction does not hold (USG-303). Opening is checked last, once its payer is known to exist.
import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { PayerNotHeld } from '../../src/transaction/payer.errors.js';
import { AttemptService } from '../../src/spending/attempts/attempt.service.js';
import { AttemptRepository } from '../../src/spending/attempts/attempt.repository.js';
import { OperationService } from '../../src/spending/operations/operation.service.js';
import { OperationRepository } from '../../src/spending/operations/operation.repository.js';
import { AllocationRepository } from '../../src/spending/operations/allocation.repository.js';
import { SettlementService } from '../../src/spending/settlement/settlement.service.js';
import { AccountRepository } from '../../src/allowance/accounts/account.repository.js';
import { AccountService } from '../../src/allowance/accounts/account.service.js';
import { MeterMovementRepository } from '../../src/allowance/meters/meter-movement.repository.js';
import { makeAdmittedReads } from '../fixtures/operation-statements.js';
import {
  ACCOUNT,
  makeAttemptLock,
  makeOperationLock,
} from '../fixtures/scripted-ledger.js';
import {
  ESTIMATE,
  makeEffectRead,
  SENT,
} from '../fixtures/settlement-statements.js';
import {
  callAttempts,
  callOperations,
  callSettlement,
  makeOperationParts,
  makeSettlementParts,
  openLedger,
} from '../fixtures/spending-calls.js';
import { underNobodysLock as lock } from '../fixtures/under-lock.js';

function setup(script: readonly ExpectedStatement[]) {
  const { db, writes } = openLedger(script);
  const attempts = new AttemptService(
    new AttemptRepository(),
    new OperationRepository(),
    new AllocationRepository(new MeterMovementRepository()),
    new AccountService(new AccountRepository()),
  );
  return {
    writes,
    forNobody: {
      ...callOperations({
        service: new OperationService(...makeOperationParts()),
        db,
        lock,
      }),
      ...callAttempts({ service: attempts, db, lock }),
      ...callSettlement({
        service: new SettlementService(...makeSettlementParts()),
        db,
        lock,
      }),
    },
  };
}

test.each([
  { method: 'openOperation', reads: makeAdmittedReads() },
  { method: 'bindExecution', reads: [makeOperationLock()] },
  { method: 'closeOperation', reads: [makeOperationLock()] },
  { method: 'reserveAttempt', reads: [makeOperationLock()] },
  {
    method: 'authorizeAttempt',
    reads: [makeAttemptLock({}), makeOperationLock()],
  },
  {
    method: 'releaseAttempt',
    reads: [makeAttemptLock({}), makeOperationLock()],
  },
  {
    method: 'settleAttempt',
    reads: [makeEffectRead('free'), makeAttemptLock(SENT), makeOperationLock()],
  },
  {
    method: 'correctAttempt',
    reads: [makeAttemptLock(ESTIMATE), makeOperationLock()],
  },
] as const)(
  'USG-303 $method for a payer whose row is not held is a defect and writes nothing',
  async ({ method, reads }) => {
    const { forNobody, writes } = setup(reads);

    const call = forNobody[method]();

    await expect(call).rejects.toStrictEqual(new PayerNotHeld(ACCOUNT));
    expect(writes()).toStrictEqual([]);
  },
);
