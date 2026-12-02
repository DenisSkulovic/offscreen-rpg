import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import type { LegacyFactEvidence } from '../../../src/contracts.js';
import { EncodingError } from '../../../src/encoding.js';
import {
  createLegacyFactVerifier,
  digestLegacyRow,
  type LegacyRowFacts,
} from '../../../src/history/legacy-facts.js';
import { planLegacyCutover } from '../../../src/history/legacy-cutover.js';
import { inferencePaidLane } from '../../../src/schema/authority.js';
import { inferenceGenerationClaim } from '../../../src/schema/allocations.js';
import {
  storytellerAttempt,
  storytellerFunding,
  storytellerOperation,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import { generation } from '@offscreen/story-persistence/generations';
import { inferenceAttempt, inferenceOperation } from '../../../src/schema/operations.js';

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

  assert.throws(
    () =>
      createLegacyFactVerifier([
        payableEvidence(digest, {
          issuer: 'unknown:issuer',
          externalGenerationId: 'gen-123',
        }),
      ]),
    EncodingError,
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

function whereColumnName(where: unknown): string | null {
  const chunks = (where as { queryChunks?: unknown[] } | undefined)?.queryChunks;
  for (const chunk of chunks ?? []) {
    const name = (chunk as { name?: unknown } | null)?.name;
    if (typeof name === 'string') {
      return name;
    }
  }
  return null;
}

function createPlanTx(tables: Partial<Record<TableName, unknown[]>>): Transaction {
  const data = tables;
  const select = () => ({
    from: (table: unknown) => {
      const tableName = resolveTable(table);
      const rows = (data[tableName] ?? []) as unknown[];
      let activeRows = rows;
      let lastWhere: unknown;
      let attemptQuery: 'all' | 'unresolved' | 'settled' = 'all';
      const chain = {
        where: (predicate?: unknown) => {
          lastWhere = predicate;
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
          if (
            tableName === 'operation' &&
            n <= 2 &&
            whereColumnName(lastWhere) === 'generation_id'
          ) {
            return rows.slice(0, n);
          }
          if (tableName === 'generation' && n <= 2) {
            return rows.slice(0, n);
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

function verifyInput(facts: LegacyRowFacts, digest = digestLegacyRow(facts)) {
  return {
    legacyAttemptId: facts.attempt.id,
    originalRowDigest: digest,
    row: facts,
  };
}

test('verifier rejects crossed row id, link, digest and issuer', () => {
  const facts = rowFacts();
  const digest = digestLegacyRow(facts);
  const verify = createLegacyFactVerifier([payableEvidence(digest)]);
  assert.equal(verify(verifyInput(facts)).kind, 'payable');
  // crossed row id
  assert.equal(
    verify({ ...verifyInput(facts), legacyAttemptId: randomUUID() }).kind,
    'unproved',
  );
  // crossed link: generation owner / attempt back-reference
  const crossedGen = rowFacts({
    generation: { ...baseGeneration(), attemptId: randomUUID() },
  });
  assert.equal(verify(verifyInput(crossedGen)).kind, 'unproved');
  const crossedOwner = rowFacts({
    generation: { ...baseGeneration(), ownerId: 'other' },
  });
  assert.equal(verify(verifyInput(crossedOwner)).kind, 'unproved');
  const crossedOp = rowFacts({
    operation: { ...baseOperation(), runId: randomUUID() },
  });
  assert.equal(verify(verifyInput(crossedOp)).kind, 'unproved');
  // changed row digest
  assert.equal(
    verify({ ...verifyInput(facts), originalRowDigest: 'ee'.repeat(32) }).kind,
    'unproved',
  );
  // payable without linked operation
  assert.equal(
    verify(verifyInput(rowFacts({ operation: null }))).kind,
    'unproved',
  );
  // issuer other than openrouter fails at construction (unknown issuer)
  assert.throws(
    () => createLegacyFactVerifier([payableEvidence(digest, { issuer: 'x:y' })]),
    EncodingError,
  );
});

test('verifier treats unknown or null metering as unproved without null-to-zero', () => {
  for (const attempt of [
    baseAttempt({ promptTokens: null }),
    baseAttempt({ completionTokens: null }),
    baseAttempt({ totalTokens: null }),
    baseAttempt({ chargedMicrousd: null }),
    baseAttempt({ totalTokens: 16 }),
  ]) {
    const facts = rowFacts({ attempt });
    const verify = createLegacyFactVerifier([payableEvidence(digestLegacyRow(facts))]);
    assert.equal(verify(verifyInput(facts)).kind, 'unproved');
  }
  const facts = rowFacts({ attempt: baseAttempt({ dispatchedAt: null }) });
  const verify = createLegacyFactVerifier([payableEvidence(digestLegacyRow(facts))]);
  assert.equal(verify(verifyInput(facts)).kind, 'unproved');
});

test('verifier validates evidence format at construction', () => {
  const digest = digestLegacyRow(rowFacts());
  for (const bad of [
    { originalRowDigest: 'AA'.repeat(32) },
    { provenanceDigest: 'abc' },
    { provenanceDigest: digest },
    { actual: { ...payableEvidence(digest).actual, microusd: '007' } },
    { actual: { ...payableEvidence(digest).actual, requests: '0' } },
    { dispatchAtMs: -1 },
    { issuer: null },
  ]) {
    assert.throws(
      () => createLegacyFactVerifier([payableEvidence(digest, bad)]),
      EncodingError,
    );
  }
  assert.throws(
    () =>
      createLegacyFactVerifier([
        { ...payableEvidence(digest), extra: 1 } as unknown as LegacyFactEvidence,
      ]),
    EncodingError,
  );
});

test('exact payable zero-charge identity is still payable with a claim', async () => {
  const attempt = baseAttempt({ chargedMicrousd: 0n, calculatedMicrousd: 0n });
  const facts = rowFacts({
    attempt,
    operation: { ...baseOperation(), consumedMicrousd: 0n },
  });
  const digest = digestLegacyRow(facts);
  const evidence = payableEvidence(digest, {
    actual: { ...payableEvidence(digest).actual, microusd: '0' },
  });
  const verify = createLegacyFactVerifier([evidence]);
  assert.equal(verify(verifyInput(facts)).kind, 'payable');
  const plan = await planLegacyCutover(
    createPlanTx({
      lane: [laneRow()],
      attempt: [attempt],
      generation: [baseGeneration()],
      operation: [facts.operation],
      claim: [],
    }),
    verify,
  );
  assert.equal(plan.kind, 'ok');
  if (plan.kind === 'ok') {
    assert.equal(plan.value.claimAdditions.length, 1);
  }
});

function laneRow() {
  return {
    id: 'primary',
    mode: 'disabled',
    revision: 5,
    stopped: true,
    activationReceipt: null,
    updatedAt: new Date(),
  };
}

function providerFreeFixture() {
  const attempt = baseAttempt({
    providerId: null,
    chargedMicrousd: 0n,
    calculatedMicrousd: null,
    reconciliation: 'unavailable',
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
  });
  const facts = rowFacts({ attempt, operation: null });
  const digest = digestLegacyRow(facts);
  const evidence = payableEvidence(digest, {
    issuer: null,
    externalGenerationId: null,
    actual: {
      requests: '1',
      input_tokens: '0',
      generated_tokens: '0',
      microusd: '0',
      background_jobs: '0',
    },
  });
  return { attempt, facts, evidence };
}

test('proven provider-free settled row plans with no claim; unwitnessed rows refuse', async () => {
  const { attempt, facts, evidence } = providerFreeFixture();
  const tables = {
    lane: [laneRow()],
    attempt: [attempt],
    generation: [baseGeneration()],
    operation: [] as unknown[],
    claim: [] as unknown[],
  };
  const ok = await planLegacyCutover(
    createPlanTx(tables),
    createLegacyFactVerifier([evidence]),
  );
  assert.equal(ok.kind, 'ok');
  if (ok.kind === 'ok') {
    assert.equal(ok.value.claimAdditions.length, 0);
  }
  // provider-free marker without witness: no evidence entry
  const none = await planLegacyCutover(
    createPlanTx(tables),
    createLegacyFactVerifier([]),
  );
  assert.equal(none.kind, 'refused');
  // marker policy is not a witness even with matching evidence
  const marker = baseAttempt({
    ...attempt,
    policy: { compatMarker: 'writer-mission-custody.v1', routeId: 'writer-scene' },
  });
  const markerFacts = rowFacts({ attempt: marker, operation: null });
  const markerEvidence = { ...evidence, originalRowDigest: digestLegacyRow(markerFacts) };
  const refusedMarker = await planLegacyCutover(
    createPlanTx({ ...tables, attempt: [marker] }),
    createLegacyFactVerifier([markerEvidence]),
  );
  assert.equal(refusedMarker.kind, 'refused');
  // provider-free with null metering is unproved
  const nullMeter = rowFacts({
    attempt: { ...attempt, promptTokens: null },
    operation: null,
  });
  assert.equal(
    createLegacyFactVerifier([
      { ...evidence, originalRowDigest: digestLegacyRow(nullMeter) },
    ])(verifyInput(nullMeter)).kind,
    'unproved',
  );
  // provider-free row with an existing claim owned by that attempt conflicts
  const claimed = await planLegacyCutover(
    createPlanTx({
      ...tables,
      claim: [
        {
          issuerNamespace: 'openrouter:production',
          externalGenerationId: Buffer.from('gen-x', 'utf8'),
          legacyAttemptId: attempt.id,
          attemptId: null,
          observedAt: new Date(),
          provenance: evidence,
          correlationHash: 'cc'.repeat(32),
        },
      ],
    }),
    createLegacyFactVerifier([evidence]),
  );
  assert.equal(claimed.kind, 'refused');
  void facts;
});

test('settled row with null providerId is verified, not skipped', async () => {
  const { attempt } = providerFreeFixture();
  const result = await planLegacyCutover(
    createPlanTx({
      lane: [laneRow()],
      attempt: [attempt],
      generation: [baseGeneration()],
      operation: [],
      claim: [],
    }),
    createLegacyFactVerifier([]),
  );
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'invalid-history');
  }
});

test('lying verifier answers are rechecked against locked rows', async () => {
  const facts = rowFacts();
  const digest = digestLegacyRow(facts);
  const good = payableEvidence(digest);
  const tables = {
    lane: [laneRow()],
    attempt: [baseAttempt()],
    generation: [baseGeneration()],
    operation: [baseOperation()],
    claim: [],
  };
  for (const evidence of [
    { ...good, originalRowDigest: 'dd'.repeat(32) },
    { ...good, externalGenerationId: 'gen-other' },
    { ...good, actual: { ...good.actual, microusd: '1' } },
    { ...good, dispatchAtMs: good.dispatchAtMs + 1 },
    { ...good, legacyAttemptId: randomUUID() },
    {
      ...good,
      classification: { ...good.classification, route: 'other' },
    },
  ]) {
    const result = await planLegacyCutover(
      createPlanTx(tables),
      () => ({ kind: 'payable', evidence }),
    );
    assert.equal(result.kind, 'refused');
  }
  const ok = await planLegacyCutover(createPlanTx(tables), () => ({
    kind: 'payable',
    evidence: good,
  }));
  assert.equal(ok.kind, 'ok');
  // verifier reporting provider-free for a payable row is refused
  const crossedKind = await planLegacyCutover(createPlanTx(tables), () => ({
    kind: 'provider-free',
    evidence: good,
  }));
  assert.equal(crossedKind.kind, 'refused');
  // duplicate generation rows are refused
  const dup = await planLegacyCutover(
    createPlanTx({ ...tables, generation: [baseGeneration(), baseGeneration()] }),
    createLegacyFactVerifier([good]),
  );
  assert.equal(dup.kind, 'refused');
});

test('duplicate claim ownership by legacy attempt with different pair conflicts', async () => {
  const facts = rowFacts();
  const evidence = payableEvidence(digestLegacyRow(facts));
  const result = await planLegacyCutover(
    createPlanTx({
      lane: [laneRow()],
      attempt: [baseAttempt()],
      generation: [baseGeneration()],
      operation: [baseOperation()],
      claim: [
        {
          issuerNamespace: 'openrouter:production',
          externalGenerationId: Buffer.from('gen-different', 'utf8'),
          legacyAttemptId: ATTEMPT_ID,
          attemptId: null,
          observedAt: new Date(),
          provenance: evidence,
          correlationHash: 'cc'.repeat(32),
        },
      ],
    }),
    createLegacyFactVerifier([evidence]),
  );
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'conflict');
  }
});
