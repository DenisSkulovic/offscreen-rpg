import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import type { Transaction } from '@offscreen/db';
import { storytellerAttempt } from '@offscreen/story-persistence/storyteller';
import {
  inferenceAttempt,
  inferenceOperation,
} from '../../../src/schema/operations.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from '../../../src/schema/allocations.js';
import type { BudgetScopeSnapshotV1 } from '@offscreen/usage-policy/budget-policy';
import { generation } from '@offscreen/story-persistence/generations';
import { storytellerOperation } from '@offscreen/story-persistence/storyteller';
import { computePlanHash } from '../../../src/authority/authority.js';
import type { LegacyFactEvidence, PartialFacts } from '../../../src/contracts.js';
import { sha256CanonicalJson } from '../../../src/encoding.js';
import { createLegacyFactVerifier, digestLegacyRow, type LegacyRowFacts } from '../../../src/history/legacy-cutover.js';
import {
  createScopePublicationHistoryVerifier,
  definitionStableBudgetKey,
  verifyScopePublicationHistory,
} from '../../../src/history/history.js';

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

// ---------------------------------------------------------------------------
// IF-E1-19 T02: transition-specific retirement quiescence (fixture transactions,
// not SQL proof). Probe selects use the `probeId` alias and read `probes[table]`.
// ---------------------------------------------------------------------------

type RetireData = {
  probes?: Readonly<Record<string, readonly unknown[]>>;
  rows?: TableRows;
  pairs?: readonly unknown[];
};

function createRetireTx(data: RetireData): Transaction {
  const calls: string[] = [];
  const tx = {
    calls,
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        const name = tableName(table);
        const isProbe = fields !== undefined && 'probeId' in fields;
        const isPair =
          fields !== undefined && 'attempt' in fields && 'operation' in fields;
        if (isProbe) {
          calls.push(`probe:${name}`);
        }
        const rows = isProbe
          ? (data.probes?.[name] ?? [])
          : isPair
            ? (data.pairs ?? [])
            : (data.rows?.[name] ?? []);
        const chain = {
          where: () => chain,
          innerJoin: () => chain,
          limit: async (n: number) => rows.slice(0, n),
        };
        return chain;
      },
    }),
    execute: async () => ({ rows: [{ now: new Date(CLOCK_MS) }] }),
  };
  return tx as unknown as Transaction;
}

const CLOCK_MS = Date.parse('2026-01-15T12:00:00.000Z');
const HOUR = 3_600_000;
const RET_ACCOUNT = '33333333-3333-4333-8333-333333333333';
const OP_ID = '11111111-1111-4111-8111-111111111111';
const ATT_ID = '22222222-2222-4222-8222-222222222222';
const NS = '55555555-5555-4555-8555-555555555555';
const GRANT = '66666666-6666-4666-8666-666666666666';
const PLATFORM = '77777777-7777-4777-8777-777777777777';
const WIRE = 'ab'.repeat(32);
const ROUTE_HASH = 'cd'.repeat(32);
const OBS = 'ef'.repeat(32);

const BASE_FACTS: PartialFacts = {
  issuer: 'openrouter:production',
  externalGenerationId: 'gen-1',
  reportedModel: 'm',
  reportedProvider: 'p',
  inputTokens: 10,
  generatedTokens: 5,
  totalTokens: 15,
  reasoningTokens: null,
  cachedRead: null,
  cachedWrite: null,
  costLexeme: '0.0001',
  chargedMicrousd: '100',
  calculatedMicrousd: null,
};

const PLAN_CLASSIFICATION = {
  capability: 'text.generate',
  route: 'writer-scene',
  model: 'model',
  provider: 'provider',
  purpose: 'writer-scene',
  accountId: RET_ACCOUNT,
  storyId: null,
} as const;

/** Genuine settled generic attempt+operation pair plus its owner claim. */
function newSettledPair(options: {
  ageMs: number;
  stored?: PartialFacts;
  digestOf?: PartialFacts;
  kind?: 'known-valid' | 'unknown';
  planHashOverride?: string;
  dispatchShiftMs?: number;
}) {
  const stored = options.stored ?? BASE_FACTS;
  const finalFacts = options.digestOf ?? stored;
  const plan = { schemaVersion: 1, classification: PLAN_CLASSIFICATION };
  const planHash = computePlanHash(plan as never);
  const dispatchMs = CLOCK_MS - options.ageMs;
  const operation = {
    id: OP_ID,
    accountId: RET_ACCOUNT,
    storyId: null,
    purpose: 'writer-scene',
    routeId: 'writer-scene',
    routeHash: ROUTE_HASH,
    planHash: options.planHashOverride ?? planHash,
    plan,
    namespaceId: NS,
    grantId: GRANT,
    grantRevision: 3,
    platformId: PLATFORM,
    platformRevision: 4,
  };
  const dispatchReceipt = {
    schemaVersion: 1,
    operationId: OP_ID,
    attemptId: ATT_ID,
    ordinal: 1,
    dispatchAtMs: dispatchMs,
    platformRevision: 4,
    grantRevision: 3,
    planHash,
    routeHash: ROUTE_HASH,
    wireHash: WIRE,
    wireBytes: 100,
    phase: 'terminal',
    activityId: 'activity-1',
    namespaceId: NS,
    grantId: GRANT,
    platformId: PLATFORM,
  };
  const dispatchHash = sha256CanonicalJson(dispatchReceipt);
  const result = {
    phase: 'terminal',
    content: [{ type: 'text', text: '{"answer":"hi"}' }],
    finishReason: 'stop',
    usage: {
      inputTokens: finalFacts.inputTokens,
      generatedTokens: finalFacts.generatedTokens,
      totalTokens: finalFacts.totalTokens,
      reasoningTokens: finalFacts.reasoningTokens,
      cachedRead: finalFacts.cachedRead,
      cachedWrite: finalFacts.cachedWrite,
      costLexeme: finalFacts.costLexeme,
      chargedMicrousd: finalFacts.chargedMicrousd,
      calculatedMicrousd: finalFacts.calculatedMicrousd,
    },
  };
  const resultHash = sha256CanonicalJson(result);
  const receipt = {
    schemaVersion: 1,
    observationDigest: OBS,
    transport: 'completion',
    wireHash: WIRE,
    observationKind: options.kind ?? 'known-valid',
    dispatchHash,
    factsDigest: sha256CanonicalJson(finalFacts),
    resultHash,
    failureCode: null,
  };
  const attempt = {
    id: ATT_ID,
    operationId: OP_ID,
    activityId: Buffer.from('activity-1', 'utf8'),
    ordinal: 1,
    phase: 'terminal',
    wireHash: WIRE,
    wireBytes: 100,
    routeHash: ROUTE_HASH,
    state: 'settled',
    dispatchAt: new Date(dispatchMs + (options.dispatchShiftMs ?? 0)),
    dispatchReceipt,
    dispatchHash,
    receipt,
    receiptHash: sha256CanonicalJson(receipt),
    result,
    resultHash,
    partialEvidence: stored,
    conflictEvidence: null,
    outcome: 'delivered',
    failureCode: null,
  };
  const provenance = {
    schemaVersion: 1,
    transport: 'completion',
    wireHash: WIRE,
    attemptId: ATT_ID,
    observationDigest: OBS,
    partial: stored,
  };
  const claim = {
    issuerNamespace: stored.issuer!,
    externalGenerationId: Buffer.from(stored.externalGenerationId!, 'utf8'),
    legacyAttemptId: null,
    attemptId: ATT_ID,
    observedAt: new Date(dispatchMs),
    provenance,
    correlationHash: sha256CanonicalJson(provenance),
  };
  return { pair: { attempt, operation }, claim };
}

function retiredDefinition(overrides: Record<string, unknown> = {}) {
  return {
    id: 'old-money',
    version: 1,
    scope: 'account' as const,
    metric: 'microusd' as const,
    limit: '600',
    window: { kind: 'rolling' as const, durationSeconds: 3_600 },
    ...overrides,
  };
}

function marker(definition = retiredDefinition()) {
  return { definition, retiredAt: '2026-01-10T00:00:00.000Z' };
}

function retireSnapshot(
  definitions: BudgetScopeSnapshotV1['definitions'],
  retired: BudgetScopeSnapshotV1['retired'],
  revision: number,
): BudgetScopeSnapshotV1 {
  return {
    schemaVersion: 1,
    scope: 'account',
    scopeKey: RET_ACCOUNT,
    revision,
    definitions,
    retired,
  };
}

/** previous: `old-money` active; next: it is newly retired. */
function retireRequest() {
  return {
    scope: 'account' as const,
    scopeKey: RET_ACCOUNT,
    previousSnapshot: retireSnapshot([retiredDefinition()], [], 1),
    nextSnapshot: retireSnapshot([], [marker()], 2),
    dbNowMs: CLOCK_MS,
  };
}

function settledData(pairBundle: ReturnType<typeof newSettledPair>): RetireData {
  return {
    pairs: [pairBundle.pair],
    rows: { inference_generation_claim: [pairBundle.claim] },
  };
}

test('retirement: aged verified settled fact on a quiescent lane expires and publishes', async () => {
  const aged = newSettledPair({ ageMs: 2 * HOUR });
  const tx = createRetireTx(settledData(aged));
  const result = await verifyScopePublicationHistory(tx, retireRequest());
  assert.deepEqual(result, { kind: 'ok', value: undefined });
  // Lane-wide probes ran (before any per-definition projection reads).
  const calls = (tx as unknown as { calls: string[] }).calls;
  assert.ok(calls.includes('probe:inference_operation'));
  assert.ok(calls.includes('probe:inference_operation_window'));
  assert.ok(calls.includes('probe:storyteller_funding'));
  assert.ok(calls.includes('probe:storyteller_run'));
});

test('retirement: in-period verified settled fact refuses even with zero charge', async () => {
  const live = newSettledPair({ ageMs: 10 * 60_000 });
  const result = await verifyScopePublicationHistory(
    createRetireTx(settledData(live)),
    retireRequest(),
  );
  assert.deepEqual(result, { kind: 'refused', code: 'unresolved-liability' });

  const zero = { ...BASE_FACTS, chargedMicrousd: '0', costLexeme: '0' };
  const zeroCharge = newSettledPair({ ageMs: 10 * 60_000, stored: zero });
  const zeroResult = await verifyScopePublicationHistory(
    createRetireTx(settledData(zeroCharge)),
    retireRequest(),
  );
  assert.deepEqual(zeroResult, { kind: 'refused', code: 'unresolved-liability' });
});

test('retirement: foreign-account open, held or uncertain operation refuses (lane-wide)', async () => {
  for (const state of ['open', 'held', 'uncertain']) {
    const result = await verifyScopePublicationHistory(
      createRetireTx({
        probes: {
          inference_operation: [{ probeId: randomUUID(), state, accountId: 'foreign' }],
        },
      }),
      retireRequest(),
    );
    assert.deepEqual(result, { kind: 'refused', code: 'unresolved-liability' }, state);
  }
});

test('retirement: unresolved exposure anywhere refuses even when the fact is aged', async () => {
  const aged = newSettledPair({ ageMs: 5 * HOUR });
  const hits: Array<[string, string]> = [
    ['inference_attempt', 'unresolved new attempt'],
    ['storyteller_attempt', 'nonterminal legacy attempt'],
    ['storyteller_operation', 'nonterminal payable legacy operation'],
    ['inference_operation_window', 'positive pending or unallocated window'],
    ['storyteller_funding', 'funding reservation'],
    ['storyteller_run', 'run reservation'],
  ];
  for (const [table, label] of hits) {
    const data = settledData(aged);
    const result = await verifyScopePublicationHistory(
      createRetireTx({ ...data, probes: { [table]: [{ probeId: 'x' }] } }),
      retireRequest(),
    );
    assert.deepEqual(result, { kind: 'refused', code: 'unresolved-liability' }, label);
  }
});

test('retirement: unmatched-selector reservation and window exposure still refuse; lane check precedes facts', async () => {
  const request = {
    ...retireRequest(),
    previousSnapshot: retireSnapshot(
      [retiredDefinition({ selector: { purpose: 'something-else' } })],
      [],
      1,
    ),
    nextSnapshot: retireSnapshot(
      [],
      [marker(retiredDefinition({ selector: { purpose: 'something-else' } }))],
      2,
    ),
  };
  const reserved = {
    attempt: { id: ATT_ID, operationId: OP_ID, state: 'reserved' },
    operation: { id: OP_ID, planHash: 'x', plan: {} },
  };
  const result = await verifyScopePublicationHistory(
    createRetireTx({
      pairs: [reserved],
      probes: { inference_attempt: [{ probeId: ATT_ID }] },
    }),
    request,
  );
  assert.deepEqual(result, { kind: 'refused', code: 'unresolved-liability' });
  // Positive window quantity refuses even though the parent operation is not open.
  const windowOnly = await verifyScopePublicationHistory(
    createRetireTx({
      probes: { inference_operation_window: [{ probeId: OP_ID }] },
    }),
    request,
  );
  assert.deepEqual(windowOnly, { kind: 'refused', code: 'unresolved-liability' });
  // Lane refusal wins over a malformed fact that would be invalid-history.
  const broken = newSettledPair({ ageMs: HOUR / 2, planHashOverride: 'ff'.repeat(32) });
  const ordered = await verifyScopePublicationHistory(
    createRetireTx({
      ...settledData(broken),
      probes: { inference_operation: [{ probeId: 'foreign' }] },
    }),
    retireRequest(),
  );
  assert.deepEqual(ordered, { kind: 'refused', code: 'unresolved-liability' });
});

test('retirement: changed charge, dispatch, plan or unknown attribution refuse through the shared validator', async () => {
  const cases: Array<[string, ReturnType<typeof newSettledPair>]> = [
    [
      'charge',
      newSettledPair({
        ageMs: 2 * HOUR,
        stored: { ...BASE_FACTS, chargedMicrousd: '101' },
        digestOf: BASE_FACTS,
      }),
    ],
    ['dispatch', newSettledPair({ ageMs: 2 * HOUR, dispatchShiftMs: 1 })],
    ['plan', newSettledPair({ ageMs: 2 * HOUR, planHashOverride: 'ff'.repeat(32) })],
    ['unknown attribution', newSettledPair({ ageMs: 2 * HOUR, kind: 'unknown' })],
  ];
  for (const [label, bundle] of cases) {
    const result = await verifyScopePublicationHistory(
      createRetireTx(settledData(bundle)),
      retireRequest(),
    );
    assert.deepEqual(result, { kind: 'refused', code: 'invalid-history' }, label);
  }
});

test('retirement: legacy settled facts use the frozen verifier and the retired window', async () => {
  const w = genuineWitness();
  // Witness dispatched 12h before the DB instant: outside a 1h window, inside 24h.
  const expiring = retireRequest();
  const verified = createScopePublicationHistoryVerifier(
    createLegacyFactVerifier([w.evidence]),
  );
  const okResult = await verified(createRetireTx({ rows: witnessRows(w) }), expiring);
  assert.deepEqual(okResult, { kind: 'ok', value: undefined });

  const wide = retiredDefinition({ window: { kind: 'rolling', durationSeconds: 86_400 } });
  const live = {
    ...expiring,
    previousSnapshot: retireSnapshot([wide], [], 1),
    nextSnapshot: retireSnapshot([], [marker(wide)], 2),
  };
  const liveResult = await verified(createRetireTx({ rows: witnessRows(w) }), live);
  assert.deepEqual(liveResult, { kind: 'refused', code: 'unresolved-liability' });

  // Without a frozen verifier the unknown legacy fact refuses invalid-history.
  const unproved = await verifyScopePublicationHistory(
    createRetireTx({ rows: witnessRows(w) }),
    expiring,
  );
  assert.deepEqual(unproved, { kind: 'refused', code: 'invalid-history' });
});

test('equivalent replacement requires lane quiescence; retained marker alone does not', async () => {
  const oldDefinition = retiredDefinition();
  const replacement = retiredDefinition({ id: 'new-money', limit: '900' });
  const replacementRequest = {
    scope: 'account' as const,
    scopeKey: RET_ACCOUNT,
    previousSnapshot: retireSnapshot([], [marker(oldDefinition)], 2),
    nextSnapshot: retireSnapshot([replacement], [marker(oldDefinition)], 3),
    dbNowMs: CLOCK_MS,
  };
  const foreignActive = await verifyScopePublicationHistory(
    createRetireTx({ probes: { inference_operation: [{ probeId: 'foreign' }] } }),
    replacementRequest,
  );
  assert.deepEqual(foreignActive, { kind: 'refused', code: 'unresolved-liability' });
  const quiescent = await verifyScopePublicationHistory(
    createRetireTx({}),
    replacementRequest,
  );
  assert.deepEqual(quiescent, { kind: 'ok', value: undefined });

  // In-period fact of the retired semantic definition blocks the replacement.
  const live = newSettledPair({ ageMs: 10 * 60_000 });
  const blocked = await verifyScopePublicationHistory(
    createRetireTx(settledData(live)),
    replacementRequest,
  );
  assert.deepEqual(blocked, { kind: 'refused', code: 'unresolved-liability' });
});

test('unchanged prior marker with later active operations allows a normal cap update', async () => {
  const hot: RetireData = {
    probes: {
      inference_operation: [{ probeId: 'active' }],
      inference_attempt: [{ probeId: 'reserved' }],
      inference_operation_window: [{ probeId: 'window' }],
    },
  };
  const active = retiredDefinition({ id: 'live-money', metric: 'requests', limit: '5' });
  const raised = { ...active, version: 2, limit: '6' };
  const request = {
    scope: 'account' as const,
    scopeKey: RET_ACCOUNT,
    previousSnapshot: retireSnapshot([active], [marker()], 2),
    nextSnapshot: retireSnapshot([raised], [marker()], 3),
    dbNowMs: CLOCK_MS,
  };
  const tx = createRetireTx(hot);
  const result = await verifyScopePublicationHistory(tx, request);
  assert.deepEqual(result, { kind: 'ok', value: undefined });
  const calls = (tx as unknown as { calls: string[] }).calls;
  assert.equal(calls.filter((c) => c.startsWith('probe:')).length, 0);
});
