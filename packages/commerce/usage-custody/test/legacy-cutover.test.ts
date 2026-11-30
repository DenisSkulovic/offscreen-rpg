import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import type { LegacyFactEvidence } from '../src/contracts.js';
import { EncodingError } from '../src/encoding.js';
import {
  createLegacyFactVerifier,
  digestLegacyRow,
  planLegacyCutover,
  type LegacyRowFacts,
} from '../src/legacy-cutover.js';
import { inferencePaidLane } from '../src/schema/authority.js';
import { inferenceGenerationClaim } from '../src/schema/allocations.js';
import {
  storytellerAttempt,
  storytellerFunding,
  storytellerOperation,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import { generation } from '@offscreen/story-persistence/generations';
import { inferenceAttempt, inferenceOperation } from '../src/schema/operations.js';

const ATTEMPT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const GENERATION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ACCOUNT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RUN_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function baseAttempt(
  overrides: Partial<typeof storytellerAttempt.$inferSelect> = {},
): typeof storytellerAttempt.$inferSelect {
  return {
    id: ATTEMPT_ID,
    generationId: GENERATION_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    ownerId: 'owner',
    storyId: null,
    draftId: null,
    purpose: 'writer-scene',
    storytellerProfileId: 'profile',
    storytellerProfileRevision: 1,
    taskInputVersion: 1,
    promptVersion: 'v1',
    recipeVersion: 'v1',
    resourcePolicyVersion: 'v1',
    requestedModel: 'model',
    requestedProvider: 'provider',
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
    chargedMicrousd: 100n,
    calculatedMicrousd: 100n,
    reconciliation: 'matched',
    requestBytes: 100,
    promptTokens: 10,
    completionTokens: 5,
    reasoningTokens: null,
    cachedTokens: null,
    cacheWriteTokens: null,
    totalTokens: 15,
    policy: { routeId: 'writer-scene' },
    providerId: 'gen-123',
    reportedModel: 'model',
    finishReason: 'stop',
    httpStatus: 200,
    durationMs: 1,
    dispatchedAt: new Date('2020-01-01T00:00:00.000Z'),
    settledAt: new Date('2020-01-01T00:00:01.000Z'),
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    dispatchAuthorityGrantId: null,
    dispatchPlatformRevision: null,
    dispatchGrantRevision: null,
    ...overrides,
  };
}

function baseGeneration(): typeof generation.$inferSelect {
  return {
    id: GENERATION_ID,
    ownerId: 'owner',
    kind: 'writer-scene',
    statusRevision: 0,
    input: { source: 'test' },
    state: 'succeeded',
    attemptId: ATTEMPT_ID,
    output: { text: 'ok' },
    failureCode: null,
    repairCandidate: null,
    repairDiagnostic: null,
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    updatedAt: new Date('2020-01-01T00:00:00.000Z'),
  };
}

function baseOperation(): typeof storytellerOperation.$inferSelect {
  return {
    generationId: GENERATION_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    ownerId: 'owner',
    purpose: 'writer-scene',
    resources: {},
    state: 'complete',
    maxModelRounds: 1,
    reservedRounds: 0,
    dispatchedRounds: 1,
    maxInputTokens: 100,
    reservedInputTokens: 0,
    consumedInputTokens: 10,
    maxGeneratedTokens: 100,
    reservedGeneratedTokens: 0,
    consumedGeneratedTokens: 5,
    maxReasoningTokens: 0,
    reservedReasoningTokens: 0,
    consumedReasoningTokens: 0,
    maxMicrousd: 1000n,
    reservedMicrousd: 0n,
    consumedMicrousd: 100n,
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    updatedAt: new Date('2020-01-01T00:00:00.000Z'),
  };
}

function rowFacts(
  overrides: Partial<LegacyRowFacts> = {},
): LegacyRowFacts {
  return {
    attempt: baseAttempt(),
    generation: baseGeneration(),
    operation: baseOperation(),
    ...overrides,
  };
}

function payableEvidence(
  digest: string,
  overrides: Partial<LegacyFactEvidence> = {},
): LegacyFactEvidence {
  return {
    legacyAttemptId: ATTEMPT_ID,
    originalRowDigest: digest,
    classification: {
      capability: 'text.generate',
      route: 'writer-scene',
      model: 'model',
      provider: 'provider',
      purpose: 'writer-scene',
      accountId: ACCOUNT_ID,
      storyId: null,
    },
    dispatchAtMs: Date.parse('2020-01-01T00:00:00.000Z'),
    actual: {
      requests: '1',
      input_tokens: '10',
      generated_tokens: '5',
      microusd: '100',
      background_jobs: '0',
    },
    provenanceDigest: 'aa'.repeat(32),
    issuer: 'openrouter:production',
    externalGenerationId: 'gen-123',
    ...overrides,
  };
}

test('createLegacyFactVerifier empty map always returns unproved', () => {
  const verify = createLegacyFactVerifier([]);
  const digest = digestLegacyRow(rowFacts());
  assert.equal(
    verify({
      legacyAttemptId: ATTEMPT_ID,
      originalRowDigest: digest,
      row: rowFacts(),
    }).kind,
    'unproved',
  );
});

test('createLegacyFactVerifier rejects duplicate legacy ids at construction', () => {
  const digest = digestLegacyRow(rowFacts());
  const evidence = payableEvidence(digest);
  assert.throws(
    () => createLegacyFactVerifier([evidence, evidence]),
    EncodingError,
  );
});

test('verifyLegacyFact returns payable only for exact digest identity and issuer', () => {
  const facts = rowFacts();
  const digest = digestLegacyRow(facts);
  const verify = createLegacyFactVerifier([payableEvidence(digest)]);
  const ok = verify({
    legacyAttemptId: ATTEMPT_ID,
    originalRowDigest: digest,
    row: facts,
  });
  assert.equal(ok.kind, 'payable');

  const wrongDigest = verify({
    legacyAttemptId: ATTEMPT_ID,
    originalRowDigest: 'ff'.repeat(32),
    row: facts,
  });
  assert.equal(wrongDigest.kind, 'unproved');

  const wrongIssuer = createLegacyFactVerifier([
    payableEvidence(digest, {
      issuer: 'unknown:issuer',
      externalGenerationId: 'gen-123',
    }),
  ]);
  assert.equal(
    wrongIssuer({
      legacyAttemptId: ATTEMPT_ID,
      originalRowDigest: digest,
      row: facts,
    }).kind,
    'unproved',
  );
});

test('verifyLegacyFact returns provider-free for null issuer and no operation', () => {
  const dispatchMs = Date.parse('2020-01-01T00:00:00.000Z');
  const attempt = baseAttempt({
    providerId: null,
    chargedMicrousd: 0n,
    calculatedMicrousd: null,
    state: 'settled',
    reconciliation: 'unavailable',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    dispatchedAt: new Date(dispatchMs),
  });
  const facts = rowFacts({
    attempt,
    operation: null,
  });
  const digest = digestLegacyRow(facts);
  const verify = createLegacyFactVerifier([
    {
      legacyAttemptId: ATTEMPT_ID,
      originalRowDigest: digest,
      classification: {
        capability: 'text.generate',
        route: 'writer-scene',
        model: 'model',
        provider: 'provider',
        purpose: 'writer-scene',
        accountId: ACCOUNT_ID,
        storyId: null,
      },
      dispatchAtMs: dispatchMs,
      actual: {
        requests: '1',
        input_tokens: '0',
        generated_tokens: '0',
        microusd: '0',
        background_jobs: '0',
      },
      provenanceDigest: 'bb'.repeat(32),
      issuer: null,
      externalGenerationId: null,
    },
  ]);
  assert.equal(
    verify({
      legacyAttemptId: ATTEMPT_ID,
      originalRowDigest: digest,
      row: facts,
    }).kind,
    'provider-free',
  );
  assert.equal(
    verify({
      legacyAttemptId: ATTEMPT_ID,
      originalRowDigest: digest,
      row: rowFacts({ operation: baseOperation() }),
    }).kind,
    'unproved',
  );
});

test('digestLegacyRow rejects missing linked generation', () => {
  assert.throws(
    () =>
      digestLegacyRow(
        rowFacts({
          generation: { ...baseGeneration(), id: randomUUID() },
        }),
      ),
    EncodingError,
  );
});

type TableName =
  | 'lane'
  | 'attempt'
  | 'generation'
  | 'operation'
  | 'funding'
  | 'run'
  | 'claim'
  | 'inference_attempt'
  | 'inference_operation';

function filterRows(
  tableName: TableName,
  rows: unknown[],
  where: unknown,
): unknown[] {
  const predicate = String(where ?? '');
  const idMatch = predicate.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i,
  );
  if (tableName === 'generation' && where !== undefined) {
    if (idMatch) {
      return rows.filter((row) => (row as { id?: string }).id === idMatch[0]);
    }
    return rows;
  }
  if (tableName === 'operation' && where !== undefined) {
    if (idMatch) {
      return rows.filter(
        (row) => (row as { generationId?: string }).generationId === idMatch[0],
      );
    }
    const nonterminal = rows.filter((row) =>
      ['open', 'uncertain'].includes((row as { state?: string }).state ?? ''),
    );
    if (
      predicate.includes('generation_id') ||
      predicate.includes('generationId')
    ) {
      return rows;
    }
    return nonterminal;
  }
  if (tableName === 'inference_operation' && where !== undefined) {
    return rows.filter((row) =>
      ['open', 'held', 'uncertain'].includes(
        (row as { state?: string }).state ?? '',
      ),
    );
  }
  if (tableName === 'inference_attempt' && where !== undefined) {
    return rows.filter((row) =>
      ['reserved', 'dispatched', 'uncertain'].includes(
        (row as { state?: string }).state ?? '',
      ),
    );
  }
  if (tableName === 'funding' && where !== undefined) {
    return rows.filter(
      (row) => (row as { reservedMicrousd?: bigint }).reservedMicrousd! > 0n,
    );
  }
  if (tableName === 'run' && where !== undefined) {
    return rows.filter(
      (row) => (row as { reservedMicrousd?: bigint }).reservedMicrousd! > 0n,
    );
  }
  if (tableName === 'lane' && where !== undefined) {
    return rows.filter((row) => (row as { id?: string }).id === 'primary');
  }
  return rows;
}

const UNRESOLVED_ATTEMPT_STATES = ['reserved', 'dispatched', 'uncertain'] as const;

function createPlanTx(tables: Partial<Record<TableName, unknown[]>>): Transaction {
  const data = tables;
  const select = () => ({
    from: (table: unknown) => {
      const tableName = resolveTable(table);
      const rows = (data[tableName] ?? []) as unknown[];
      let activeRows = rows;
      let attemptQuery: 'all' | 'unresolved' | 'settled' = 'all';
      const chain = {
        where: (predicate?: unknown) => {
          activeRows = filterRows(tableName, rows, predicate);
          if (tableName === 'attempt') {
            if (/settled/i.test(String(predicate ?? ''))) {
              attemptQuery = 'settled';
            } else {
              attemptQuery = 'unresolved';
            }
          }
          return chain;
        },
        orderBy: () => chain,
        limit: async (n: number) => {
          if (tableName === 'operation' && n === 1) {
            return rows.slice(0, 1);
          }
          if (tableName === 'generation' && n === 1) {
            return rows.slice(0, 1);
          }
          if (tableName === 'attempt') {
            if (attemptQuery === 'unresolved' && n <= 2) {
              return rows
                .filter((row) =>
                  UNRESOLVED_ATTEMPT_STATES.includes(
                    (row as { state?: string }).state as (typeof UNRESOLVED_ATTEMPT_STATES)[number],
                  ),
                )
                .slice(0, n);
            }
            if (attemptQuery === 'settled') {
              return rows
                .filter((row) => (row as { state?: string }).state === 'settled')
                .slice(0, n);
            }
            if (attemptQuery === 'unresolved') {
              return rows.slice(0, n);
            }
          }
          return activeRows.slice(0, n);
        },
        innerJoin: () => chain,
        for: () => chain,
        then(
          onFulfilled?: (value: unknown[]) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) {
          if (tableName === 'attempt') {
            return Promise.resolve(rows.slice(0, 10_001)).then(onFulfilled, onRejected);
          }
          return Promise.resolve(activeRows).then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
    execute: async () => ({ rows: [{ locked: true }], rowCount: 1 }),
  });
  return {
    select,
    execute: async () => ({ rows: [{ locked: true }], rowCount: 1 }),
  } as unknown as Transaction;
}

function resolveTable(table: unknown): TableName {
  if (table === inferencePaidLane) {
    return 'lane';
  }
  if (table === storytellerAttempt) {
    return 'attempt';
  }
  if (table === generation) {
    return 'generation';
  }
  if (table === storytellerOperation) {
    return 'operation';
  }
  if (table === storytellerFunding) {
    return 'funding';
  }
  if (table === storytellerRun) {
    return 'run';
  }
  if (table === inferenceGenerationClaim) {
    return 'claim';
  }
  if (table === inferenceAttempt) {
    return 'inference_attempt';
  }
  if (table === inferenceOperation) {
    return 'inference_operation';
  }
  throw new Error('unknown table');
}

test('planLegacyCutover refuses unknown lane mode and activation receipt', async () => {
  const verify = createLegacyFactVerifier([]);
  const tx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'new-exclusive',
        revision: 1,
        stopped: true,
        activationReceipt: { fixture: true },
        updatedAt: new Date(),
      },
    ],
  });
  const result = await planLegacyCutover(tx, verify);
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'mode-disabled');
  }
});

test('planLegacyCutover refuses unresolved legacy exposure', async () => {
  const verify = createLegacyFactVerifier([]);
  const tx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'disabled',
        revision: 1,
        stopped: true,
        activationReceipt: null,
        updatedAt: new Date(),
      },
    ],
    attempt: [
      baseAttempt({ id: randomUUID(), state: 'reserved' }),
    ],
  });
  const result = await planLegacyCutover(tx, verify);
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'unresolved-liability');
  }
});

test('planLegacyCutover refuses marker-only zero-cost and missing dispatch rows', async () => {
  const facts = rowFacts();
  const digest = digestLegacyRow(facts);
  const verify = createLegacyFactVerifier([payableEvidence(digest)]);
  const markerAttempt = baseAttempt({
    id: randomUUID(),
    policy: { compatMarker: 'writer-mission-custody.v1', routeId: 'writer-scene' },
  });
  const zeroAttempt = baseAttempt({
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    chargedMicrousd: 0n,
    providerId: 'gen-zero',
  });
  const missingDispatch = baseAttempt({
    id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
    dispatchedAt: null,
    providerId: 'gen-missing',
  });
  const tx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'disabled',
        revision: 2,
        stopped: true,
        activationReceipt: null,
        updatedAt: new Date(),
      },
    ],
    attempt: [markerAttempt],
    generation: [
      { ...baseGeneration(), id: markerAttempt.generationId, attemptId: markerAttempt.id },
    ],
    funding: [],
    run: [],
    claim: [],
  });
  assert.equal((await planLegacyCutover(tx, verify)).kind, 'refused');

  const zeroTx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'disabled',
        revision: 2,
        stopped: true,
        activationReceipt: null,
        updatedAt: new Date(),
      },
    ],
    attempt: [zeroAttempt],
    generation: [
      { ...baseGeneration(), id: zeroAttempt.generationId, attemptId: zeroAttempt.id },
    ],
    funding: [],
    run: [],
    claim: [],
  });
  assert.equal((await planLegacyCutover(zeroTx, verify)).kind, 'refused');

  const missingTx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'disabled',
        revision: 2,
        stopped: true,
        activationReceipt: null,
        updatedAt: new Date(),
      },
    ],
    attempt: [missingDispatch],
    generation: [
      {
        ...baseGeneration(),
        id: missingDispatch.generationId,
        attemptId: missingDispatch.id,
      },
    ],
    funding: [],
    run: [],
    claim: [],
  });
  assert.equal((await planLegacyCutover(missingTx, verify)).kind, 'refused');
});

test('planLegacyCutover refuses duplicate claim ownership conflict', async () => {
  const facts = rowFacts();
  const digest = digestLegacyRow(facts);
  const evidence = payableEvidence(digest);
  const verify = createLegacyFactVerifier([evidence]);
  const tx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'legacy-retained',
        revision: 3,
        stopped: true,
        activationReceipt: null,
        updatedAt: new Date(),
      },
    ],
    attempt: [baseAttempt()],
    generation: [baseGeneration()],
    operation: [baseOperation()],
    funding: [
      {
        id: ACCOUNT_ID,
        limitMicrousd: 0n,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
        stopped: true,
        verifiedAt: new Date(),
      },
    ],
    run: [
      {
        id: RUN_ID,
        accountId: ACCOUNT_ID,
        limitMicrousd: 0n,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
        maxAttempts: 1,
        admittedAttempts: 0,
        enabled: false,
      },
    ],
    claim: [
      {
        issuerNamespace: 'openrouter:production',
        externalGenerationId: Buffer.from('gen-123', 'utf8'),
        legacyAttemptId: randomUUID(),
        attemptId: null,
        observedAt: new Date(),
        provenance: evidence,
        correlationHash: 'cc'.repeat(32),
      },
    ],
  });
  const result = await planLegacyCutover(tx, verify);
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'conflict');
  }
});

test('planLegacyCutover returns deterministic plan hash for quiescent history', async () => {
  const facts = rowFacts();
  const digest = digestLegacyRow(facts);
  const evidence = payableEvidence(digest);
  const verify = createLegacyFactVerifier([evidence]);
  const tx = createPlanTx({
    lane: [
      {
        id: 'primary',
        mode: 'disabled',
        revision: 4,
        stopped: true,
        activationReceipt: null,
        updatedAt: new Date(),
      },
    ],
    attempt: [baseAttempt()],
    generation: [baseGeneration()],
    operation: [baseOperation()],
    funding: [
      {
        id: ACCOUNT_ID,
        limitMicrousd: 0n,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
        stopped: true,
        verifiedAt: new Date(),
      },
    ],
    run: [
      {
        id: RUN_ID,
        accountId: ACCOUNT_ID,
        limitMicrousd: 0n,
        settledMicrousd: 0n,
        reservedMicrousd: 0n,
        maxAttempts: 1,
        admittedAttempts: 0,
        enabled: false,
      },
    ],
    claim: [],
  });
  const first = await planLegacyCutover(tx, verify);
  const second = await planLegacyCutover(tx, verify);
  assert.equal(first.kind, 'ok');
  assert.equal(second.kind, 'ok');
  if (first.kind === 'ok' && second.kind === 'ok') {
    assert.equal(first.value.planHash, second.value.planHash);
    assert.equal(first.value.schemaVersion, 1);
    assert.equal(first.value.laneRevision, 4);
    assert.match(first.value.historyDigest, /^[a-f0-9]{64}$/);
    assert.equal(first.value.claimAdditions.length, 1);
    assert.equal(
      first.value.claimAdditions[0]!.issuerNamespace,
      'openrouter:production',
    );
  }
});