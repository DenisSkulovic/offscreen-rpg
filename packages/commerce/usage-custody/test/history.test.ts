import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { Transaction } from '@offscreen/db';
import { storytellerAttempt } from '@offscreen/story-persistence/storyteller';
import {
  inferenceAttempt,
  inferenceOperation,
} from '../src/schema/operations.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from '../src/schema/allocations.js';
import type { BudgetScopeSnapshotV1 } from '@offscreen/usage-policy/budget-policy';
import type { LegacyFactEvidence } from '../src/contracts.js';
import {
  createScopePublicationHistoryVerifier,
  definitionStableBudgetKey,
  verifyScopePublicationHistory,
} from '../src/history.js';

const ACCOUNT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function rollingMicrousdDefinition() {
  return {
    id: 'acct-money',
    version: 1,
    scope: 'account' as const,
    metric: 'microusd' as const,
    limit: '600',
    window: { kind: 'rolling' as const, durationSeconds: 86_400 },
  };
}

function accountSnapshot(
  definitions: BudgetScopeSnapshotV1['definitions'] = [rollingMicrousdDefinition()],
): BudgetScopeSnapshotV1 {
  return {
    schemaVersion: 1,
    scope: 'account',
    scopeKey: ACCOUNT_ID,
    revision: 1,
    definitions,
    retired: [],
  };
}

type TableRows = Readonly<Record<string, readonly unknown[]>>;

function tableName(table: unknown): string {
  return getTableConfig(table as Parameters<typeof getTableConfig>[0]).name;
}

function createFixtureTransaction(rows: TableRows): Transaction {
  const defaultClock = new Date('2026-01-15T12:00:00.000Z');

  const selectBuilder = (tableKey: string) => {
    const chain = {
      where: () => chain,
      innerJoin: () => chain,
      for: () => chain,
      limit: async (requested: number) => {
        if (tableKey === 'inference_operation' && requested === 1) {
          return [{ now: defaultClock }];
        }
        const data = rows[tableKey] ?? [];
        if (data.length > requested) {
          return data.slice(0, requested);
        }
        return data;
      },
    };
    return chain;
  };

  return {
    select: () => ({
      from: (table: unknown) => selectBuilder(tableName(table)),
    }),
    execute: async () => ({
      rows: [{ now: defaultClock }],
    }),
  } as unknown as Transaction;
}

function legacySettledAttempt(overrides?: Partial<Record<string, unknown>>) {
  return {
    id: randomUUID(),
    accountId: ACCOUNT_ID,
    storyId: null,
    state: 'settled',
    dispatchedAt: new Date('2026-01-14T12:00:00.000Z'),
    promptTokens: 200,
    completionTokens: 40,
    chargedMicrousd: 400n,
    requestedModel: 'fixture-model',
    requestedProvider: 'fixture-provider',
    purpose: 'fixture-purpose',
    providerId: 'issuer-fixture',
    policy: { routeId: 'fake:economy' },
    ...overrides,
  };
}

test('definitionStableBudgetKey is stable across equivalent selector serialization', () => {
  const withSelector = {
    id: 'acct-money',
    version: 1,
    scope: 'account' as const,
    metric: 'microusd' as const,
    limit: '600',
    window: { kind: 'rolling' as const, durationSeconds: 86_400 },
    selector: { purpose: 'fixture-purpose' },
  };
  const sameSelector = {
    ...withSelector,
    selector: { purpose: 'fixture-purpose' },
  };
  assert.equal(
    definitionStableBudgetKey(withSelector),
    definitionStableBudgetKey(sameSelector),
  );
  const differentPurpose = {
    ...withSelector,
    selector: { purpose: 'different-purpose' },
  };
  assert.notEqual(
    definitionStableBudgetKey(withSelector),
    definitionStableBudgetKey(differentPurpose),
  );
});

test('verifyScopePublicationHistory accepts empty definitions with no exposure', async () => {
  const tx = createFixtureTransaction({});
  const request = {
    scope: 'account' as const,
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot([]),
    previousSnapshot: null,
  };
  const result = await verifyScopePublicationHistory(tx, request);
  assert.equal(result.kind, 'ok');
});

test('unknown legacy settled facts refuse instead of becoming nonmatching', async () => {
  const tx = createFixtureTransaction({
    storyteller_attempt: [legacySettledAttempt()],
  });
  const request = {
    scope: 'account' as const,
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot(),
    previousSnapshot: null,
  };
  const result = await verifyScopePublicationHistory(tx, request);
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-history');
});

test('unproved legacy verifier refuses payable settled history', async () => {
  const verifier = createScopePublicationHistoryVerifier(async () => ({
    kind: 'unproved',
  }));
  const tx = createFixtureTransaction({
    storyteller_attempt: [legacySettledAttempt()],
  });
  const request = {
    scope: 'account' as const,
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot(),
    previousSnapshot: null,
  };
  const result = await verifier(tx, request);
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-history');
});

test('legacy projection uses dispatch time from the attempt, not allocation rows', async () => {
  let observedDispatch: number | null = null;
  const verifier = createScopePublicationHistoryVerifier(async (evidence: LegacyFactEvidence) => {
    observedDispatch = evidence.dispatchAtMs;
    return {
      kind: 'proven-payable',
      evidence,
    };
  });
  const attempt = legacySettledAttempt({
    dispatchedAt: new Date('2026-01-10T10:00:00.000Z'),
  });
  const tx = createFixtureTransaction({
    storyteller_attempt: [attempt],
    inference_usage_allocation: [
      {
        attemptId: attempt.id,
        budgetId: 'acct-money',
        operationId: randomUUID(),
        state: 'settled',
        dispatchAt: new Date('2026-01-11T10:00:00.000Z'),
        actualQuantity: 400n,
        reservedQuantity: 400n,
        scope: 'account',
        scopeKey: ACCOUNT_ID,
        metric: 'microusd',
      },
    ],
  });
  const result = await verifier(tx, {
    scope: 'account',
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot(),
    previousSnapshot: null,
  });
  assert.equal(result.kind, 'ok');
  assert.equal(observedDispatch, new Date('2026-01-10T10:00:00.000Z').getTime());
});

test('row cap overflow refuses without returning a partial sum', async () => {
  const attempts = Array.from({ length: 10_001 }, (_, index) =>
    legacySettledAttempt({ id: `legacy-${index}` }),
  );
  const tx = createFixtureTransaction({
    storyteller_attempt: attempts,
  });
  const result = await verifyScopePublicationHistory(tx, {
    scope: 'account',
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot(),
    previousSnapshot: null,
  });
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'invalid-history');
});

test('duplicate attempt identity in projection refuses with conflict', async () => {
  const attemptId = randomUUID();
  const attemptA = legacySettledAttempt({ id: attemptId });
  const attemptB = legacySettledAttempt({ id: attemptId, chargedMicrousd: 800n });
  const verifier = createScopePublicationHistoryVerifier(async (evidence) => ({
    kind: 'proven-payable',
    evidence,
  }));
  const tx = createFixtureTransaction({
    storyteller_attempt: [attemptA, attemptB],
  });
  const result = await verifier(tx, {
    scope: 'account',
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot(),
    previousSnapshot: null,
  });
  assert.equal(result.kind, 'refused');
  assert.equal(result.code, 'conflict');
});

test('fixture transaction stubs are not presented as SQL proof', () => {
  assert.equal(tableName(storytellerAttempt), 'storyteller_attempt');
  assert.equal(tableName(inferenceAttempt), 'inference_attempt');
  assert.equal(tableName(inferenceOperation), 'inference_operation');
  assert.equal(tableName(inferenceUsageAllocation), 'inference_usage_allocation');
  assert.equal(tableName(inferenceOperationWindow), 'inference_operation_window');
  assert.equal(tableName(inferenceGenerationClaim), 'inference_generation_claim');
});
