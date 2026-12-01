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
import { generation } from '@offscreen/story-persistence/generations';
import { storytellerOperation } from '@offscreen/story-persistence/storyteller';
import type { LegacyFactEvidence } from '../src/contracts.js';
import { sha256CanonicalJson } from '../src/encoding.js';
import { createLegacyFactVerifier, digestLegacyRow, type LegacyRowFacts } from '../src/legacy-cutover.js';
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

const WITNESS_DISPATCH = new Date('2026-01-15T00:00:00.000Z');

type WitnessAttempt = typeof storytellerAttempt.$inferSelect;

/** Genuine complete original row witness (attempt + generation + operation) with matching claim. */
function genuineWitness() {
  const id = randomUUID();
  const generationId = randomUUID();
  const attempt: WitnessAttempt = {
    id,
    generationId,
    accountId: ACCOUNT_ID,
    runId: randomUUID(),
    ownerId: 'owner',
    storyId: null,
    draftId: null,
    purpose: 'fixture-purpose',
    storytellerProfileId: 'profile',
    storytellerProfileRevision: 1,
    taskInputVersion: 1,
    promptVersion: 'v1',
    recipeVersion: 'v1',
    resourcePolicyVersion: 'v1',
    requestedModel: 'fixture-model',
    requestedProvider: 'fixture-provider',
    priceVersion: 'v1',
    attribution: { source: 'test' },
    state: 'settled',
    reservedMicrousd: 0n,
    reservedInputTokens: 0,
    reservedGeneratedTokens: 0,
    reservedReasoningTokens: 0,
    estimatedMicrousd: 0n,
    estimatedInputTokens: 0,
    estimationMethod: 'fixed',
    chargedMicrousd: 400n,
    calculatedMicrousd: 400n,
    reconciliation: 'matched',
    requestBytes: 100,
    promptTokens: 200,
    completionTokens: 40,
    reasoningTokens: null,
    cachedTokens: null,
    cacheWriteTokens: null,
    totalTokens: 240,
    policy: { routeId: 'fake:economy' },
    providerId: 'gen-witness',
    reportedModel: 'fixture-model',
    finishReason: 'stop',
    httpStatus: 200,
    durationMs: 1,
    dispatchedAt: WITNESS_DISPATCH,
    settledAt: new Date(WITNESS_DISPATCH.getTime() + 1000),
    createdAt: WITNESS_DISPATCH,
    dispatchAuthorityGrantId: null,
    dispatchPlatformRevision: null,
    dispatchGrantRevision: null,
  };
  const generationRow: typeof generation.$inferSelect = {
    id: generationId,
    ownerId: 'owner',
    kind: 'fixture-purpose',
    statusRevision: 0,
    input: { source: 'test' },
    state: 'succeeded',
    attemptId: id,
    output: { text: 'ok' },
    failureCode: null,
    repairCandidate: null,
    repairDiagnostic: null,
    createdAt: WITNESS_DISPATCH,
    updatedAt: WITNESS_DISPATCH,
  };
  const operationRow: typeof storytellerOperation.$inferSelect = {
    generationId,
    accountId: ACCOUNT_ID,
    runId: attempt.runId,
    ownerId: 'owner',
    purpose: 'fixture-purpose',
    resources: {},
    state: 'complete',
    maxModelRounds: 1,
    reservedRounds: 0,
    dispatchedRounds: 1,
    maxInputTokens: 1000,
    reservedInputTokens: 0,
    consumedInputTokens: 200,
    maxGeneratedTokens: 1000,
    reservedGeneratedTokens: 0,
    consumedGeneratedTokens: 40,
    maxReasoningTokens: 0,
    reservedReasoningTokens: 0,
    consumedReasoningTokens: 0,
    maxMicrousd: 1000n,
    reservedMicrousd: 0n,
    consumedMicrousd: 400n,
    createdAt: WITNESS_DISPATCH,
    updatedAt: WITNESS_DISPATCH,
  };
  const facts: LegacyRowFacts = { attempt, generation: generationRow, operation: operationRow };
  const evidence: LegacyFactEvidence = {
    legacyAttemptId: id,
    originalRowDigest: digestLegacyRow(facts),
    classification: {
      capability: 'text.generate',
      route: 'fake:economy',
      model: 'fixture-model',
      provider: 'fixture-provider',
      purpose: 'fixture-purpose',
      accountId: ACCOUNT_ID,
      storyId: null,
    },
    dispatchAtMs: WITNESS_DISPATCH.getTime(),
    actual: {
      requests: '1',
      input_tokens: '200',
      generated_tokens: '40',
      microusd: '400',
      background_jobs: '0',
    },
    provenanceDigest: 'aa'.repeat(32),
    issuer: 'openrouter:production',
    externalGenerationId: 'gen-witness',
  };
  const claim = {
    issuerNamespace: 'openrouter:production',
    externalGenerationId: Buffer.from('gen-witness', 'utf8'),
    legacyAttemptId: id,
    attemptId: null,
    observedAt: WITNESS_DISPATCH,
    provenance: evidence,
    correlationHash: sha256CanonicalJson(evidence),
  };
  return { attempt, facts, evidence, generationRow, operationRow, claim };
}

function witnessRows(w: ReturnType<typeof genuineWitness>): TableRows {
  return {
    storyteller_attempt: [w.attempt],
    generation: [w.generationRow],
    storyteller_operation: [w.operationRow],
    inference_generation_claim: [w.claim],
    inference_paid_lane: [{ id: 'primary', mode: 'legacy-retained', activationReceipt: null }],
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
  const w = genuineWitness();
  const verifier = createScopePublicationHistoryVerifier(() => ({
    kind: 'unproved',
  }));
  const tx = createFixtureTransaction(witnessRows(w));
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

test('legacy projection verifies the genuine complete-row witness and accepts it', async () => {
  const w = genuineWitness();
  let calls = 0;
  const inner = createLegacyFactVerifier([w.evidence]);
  const verifier = createScopePublicationHistoryVerifier((input) => {
    calls += 1;
    assert.equal(input.originalRowDigest, w.evidence.originalRowDigest);
    assert.equal(input.row.attempt.dispatchedAt?.getTime(), w.evidence.dispatchAtMs);
    return inner(input);
  });
  const tx = createFixtureTransaction({
    ...witnessRows(w),
    inference_usage_allocation: [
      {
        attemptId: w.attempt.id,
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
  const request = {
    scope: 'account' as const,
    scopeKey: ACCOUNT_ID,
    nextSnapshot: accountSnapshot(),
    previousSnapshot: null,
  };
  const result = await verifier(tx, request);
  assert.equal(result.kind, 'ok');
  assert.equal(calls, 1);

  // Echo-style crossed evidence (digest of a different row) is refused.
  const crossed = createScopePublicationHistoryVerifier(
    createLegacyFactVerifier([{ ...w.evidence, originalRowDigest: 'ee'.repeat(32) }]),
  );
  const refusedResult = await crossed(tx, request);
  assert.equal(refusedResult.kind, 'refused');
  assert.equal(refusedResult.code, 'invalid-history');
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
  const verifier = createScopePublicationHistoryVerifier(() => ({ kind: 'unproved' }));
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
