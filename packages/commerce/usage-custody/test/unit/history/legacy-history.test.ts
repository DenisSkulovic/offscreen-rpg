import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import { generation } from '@offscreen/story-persistence/generations';
import {
  storytellerAttempt,
  storytellerOperation,
} from '@offscreen/story-persistence/storyteller';
import type { UsageBudgetPolicyV1 } from '@offscreen/usage-policy/budget-policy';
import type { LegacyFactEvidence } from '../../../src/contracts.js';
import { sha256CanonicalJson } from '../../../src/encoding.js';
import {
  createLegacyFactVerifier,
  digestLegacyRow,
  type LegacyRowFacts,
} from '../../../src/history/legacy-cutover.js';
import { projectLegacyUsageLocked } from '../../../src/history/legacy-history.js';
import { inferenceGenerationClaim } from '../../../src/schema/allocations.js';
import { inferencePaidLane } from '../../../src/schema/authority.js';

type Att = typeof storytellerAttempt.$inferSelect;
type Claim = typeof inferenceGenerationClaim.$inferSelect;

const ACCOUNT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const RUN_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const STORY_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const NOW_MS = Date.parse('2020-01-02T00:00:00.000Z');
const DISPATCH = new Date('2020-01-01T12:00:00.000Z');

function uid(n: number): string {
  return `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
}
function gid(n: number): string {
  return `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, '0')}`;
}

function attempt(n: number, overrides: Partial<Att> = {}): Att {
  return {
    id: uid(n),
    generationId: gid(n),
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    ownerId: 'owner',
    storyId: STORY_ID,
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
    providerId: `gen-${n}`,
    reportedModel: 'model',
    finishReason: 'stop',
    httpStatus: 200,
    durationMs: 1,
    dispatchedAt: DISPATCH,
    settledAt: new Date('2020-01-01T12:00:01.000Z'),
    createdAt: DISPATCH,
    dispatchAuthorityGrantId: null,
    dispatchPlatformRevision: null,
    dispatchGrantRevision: null,
    ...overrides,
  };
}

function generationRow(n: number): typeof generation.$inferSelect {
  return {
    id: gid(n),
    ownerId: 'owner',
    kind: 'writer-scene',
    statusRevision: 0,
    input: { source: 'test' },
    state: 'succeeded',
    attemptId: uid(n),
    output: { text: 'ok' },
    failureCode: null,
    repairCandidate: null,
    repairDiagnostic: null,
    createdAt: DISPATCH,
    updatedAt: DISPATCH,
  };
}

function operationRow(n: number): typeof storytellerOperation.$inferSelect {
  return {
    generationId: gid(n),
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
    createdAt: DISPATCH,
    updatedAt: DISPATCH,
  };
}

function classification(n: number, overrides: Partial<LegacyFactEvidence['classification']> = {}) {
  void n;
  return {
    capability: 'text.generate' as const,
    route: 'writer-scene',
    model: 'model',
    provider: 'provider',
    purpose: 'writer-scene',
    accountId: ACCOUNT_ID,
    storyId: STORY_ID as string | null,
    ...overrides,
  };
}

type Case = { facts: LegacyRowFacts; evidence: LegacyFactEvidence };

function payable(n: number, attemptOverrides: Partial<Att> = {}): Case {
  const facts: LegacyRowFacts = {
    attempt: attempt(n, attemptOverrides),
    generation: generationRow(n),
    operation: operationRow(n),
  };
  return {
    facts,
    evidence: {
      legacyAttemptId: uid(n),
      originalRowDigest: digestLegacyRow(facts),
      classification: classification(n),
      dispatchAtMs: facts.attempt.dispatchedAt!.getTime(),
      actual: {
        requests: '1',
        input_tokens: '10',
        generated_tokens: '5',
        microusd: String(facts.attempt.chargedMicrousd),
        background_jobs: '0',
      },
      provenanceDigest: 'aa'.repeat(32),
      issuer: 'openrouter:production',
      externalGenerationId: `gen-${n}`,
    },
  };
}

function providerFree(n: number): Case {
  const facts: LegacyRowFacts = {
    attempt: attempt(n, {
      providerId: null,
      chargedMicrousd: 0n,
      calculatedMicrousd: 0n,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    }),
    generation: generationRow(n),
    operation: null,
  };
  return {
    facts,
    evidence: {
      legacyAttemptId: uid(n),
      originalRowDigest: digestLegacyRow(facts),
      classification: classification(n),
      dispatchAtMs: DISPATCH.getTime(),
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
  };
}

function claimFor(c: Case, overrides: Partial<Claim> = {}): Claim {
  return {
    issuerNamespace: 'openrouter:production',
    externalGenerationId: Buffer.from(c.evidence.externalGenerationId!, 'utf8'),
    legacyAttemptId: c.evidence.legacyAttemptId,
    attemptId: null,
    observedAt: DISPATCH,
    provenance: c.evidence,
    correlationHash: sha256CanonicalJson(c.evidence),
    ...overrides,
  };
}

function paramsOf(node: unknown, out: unknown[] = []): unknown[] {
  if (node === null || typeof node !== 'object') return out;
  const record = node as { queryChunks?: unknown[]; encoder?: unknown; value?: unknown };
  if (Array.isArray(record.queryChunks)) {
    for (const chunk of record.queryChunks) paramsOf(chunk, out);
  } else if ('encoder' in record) {
    out.push(record.value);
  }
  return out;
}

function fakeTx(data: {
  candidates: Att[];
  facts?: LegacyRowFacts[];
  claims?: Claim[];
  lane?: { mode: string; activationReceipt: unknown } | null;
}): Transaction {
  const lane = data.lane === undefined ? { mode: 'legacy-retained', activationReceipt: null } : data.lane;
  const filtered = (rows: unknown[], predicate: unknown) => {
    const params = paramsOf(predicate);
    return rows.filter((row) =>
      params.every((p) =>
        Object.values(row as object).some((v) =>
          Buffer.isBuffer(v) ? false : v === p,
        ),
      ),
    );
  };
  return {
    select: () => ({
      from: (table: unknown) => {
        let rows: unknown[] = [];
        let unfiltered = true;
        let predicate: unknown;
        if (table === storytellerAttempt) rows = data.candidates;
        else if (table === generation) {
          rows = (data.facts ?? []).map((f) => f.generation);
          unfiltered = false;
        } else if (table === storytellerOperation) {
          rows = (data.facts ?? []).flatMap((f) => (f.operation ? [f.operation] : []));
          unfiltered = false;
        } else if (table === inferenceGenerationClaim) {
          rows = data.claims ?? [];
          unfiltered = false;
        } else if (table === inferencePaidLane) {
          rows = lane === null ? [] : [{ id: 'primary', ...lane }];
        } else throw new Error('unexpected table');
        const chain = {
          where: (p: unknown) => {
            predicate = p;
            return chain;
          },
          limit: async (n: number) =>
            (unfiltered ? rows : filtered(rows, predicate)).slice(0, n),
        };
        return chain;
      },
    }),
  } as unknown as Transaction;
}

const definition = (overrides: Record<string, unknown> = {}): UsageBudgetPolicyV1 =>
  ({
    id: 'daily',
    version: 1,
    scope: 'account',
    metric: 'microusd',
    limit: 1000,
    window: { kind: 'rolling', durationSeconds: 86_400 },
    ...overrides,
  }) as unknown as UsageBudgetPolicyV1;

function input(def: UsageBudgetPolicyV1 = definition(), scope: 'platform' | 'account' | 'story' = 'account') {
  return {
    scope,
    scopeKey: scope === 'platform' ? ('platform' as const) : (ACCOUNT_ID as string),
    definition: def,
    dbNowMs: NOW_MS,
  };
}

test('verified payable and provider-free facts project exact original quantities', async () => {
  const p = payable(1);
  const f = providerFree(2);
  const tx = fakeTx({
    candidates: [p.facts.attempt, f.facts.attempt],
    facts: [p.facts, f.facts],
    claims: [claimFor(p)],
  });
  const verify = createLegacyFactVerifier([p.evidence, f.evidence]);
  const result = await projectLegacyUsageLocked(tx, input(), verify);
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.deepEqual(
    result.value.map((c) => [c.attemptId, c.quantity, c.dispatchAtMs, c.inPeriod]),
    [
      [uid(1), 100n, DISPATCH.getTime(), true],
      [uid(2), 0n, DISPATCH.getTime(), true],
    ],
  );
});

test('nonmatching selector still verifies; unknown even nonmatching refuses', async () => {
  const p = payable(1);
  const nonmatching = definition({ selector: { model: 'other' } });
  const base = { candidates: [p.facts.attempt], facts: [p.facts], claims: [claimFor(p)] };
  const ok = await projectLegacyUsageLocked(
    fakeTx(base),
    input(nonmatching),
    createLegacyFactVerifier([p.evidence]),
  );
  assert.deepEqual(ok, { kind: 'ok', value: [] });
  const unknown = await projectLegacyUsageLocked(
    fakeTx(base),
    input(nonmatching),
    createLegacyFactVerifier([]),
  );
  assert.deepEqual(unknown, { kind: 'refused', code: 'invalid-history' });
});

test('out-of-window verified fact retains dispatch time with inPeriod false', async () => {
  const old = new Date('2019-01-01T00:00:00.000Z');
  const p = payable(1, { dispatchedAt: old });
  const result = await projectLegacyUsageLocked(
    fakeTx({ candidates: [p.facts.attempt], facts: [p.facts], claims: [claimFor(p)] }),
    input(),
    createLegacyFactVerifier([p.evidence]),
  );
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.equal(result.value[0]!.dispatchAtMs, old.getTime());
    assert.equal(result.value[0]!.inPeriod, false);
  }
});

test('unresolved state refuses regardless of selector or date', async () => {
  const old = attempt(1, { state: 'dispatched', dispatchedAt: new Date('2000-01-01T00:00:00.000Z') });
  const result = await projectLegacyUsageLocked(
    fakeTx({ candidates: [old] }),
    input(definition({ selector: { model: 'other' } })),
    createLegacyFactVerifier([]),
  );
  assert.deepEqual(result, { kind: 'refused', code: 'unresolved-liability' });
});

test('crossed claim digest or owner refuses; missing claim after activation refuses', async () => {
  const p = payable(1);
  const verify = createLegacyFactVerifier([p.evidence]);
  const base = { candidates: [p.facts.attempt], facts: [p.facts] };
  const crossed = await projectLegacyUsageLocked(
    fakeTx({ ...base, claims: [claimFor(p, { correlationHash: '00'.repeat(32) })] }),
    input(),
    verify,
  );
  assert.deepEqual(crossed, { kind: 'refused', code: 'conflict' });
  const crossedId = await projectLegacyUsageLocked(
    fakeTx({
      ...base,
      claims: [claimFor(p, { externalGenerationId: Buffer.from('gen-other') })],
    }),
    input(),
    verify,
  );
  assert.deepEqual(crossedId, { kind: 'refused', code: 'conflict' });
  const missing = await projectLegacyUsageLocked(
    fakeTx({ ...base, lane: { mode: 'new-exclusive', activationReceipt: { r: 1 } } }),
    input(),
    verify,
  );
  assert.deepEqual(missing, { kind: 'refused', code: 'invalid-history' });
  const preActivation = await projectLegacyUsageLocked(fakeTx(base), input(), verify);
  assert.equal(preActivation.kind, 'ok');
});

test('provider-free fact with a claim, bad lane and future dispatch refuse', async () => {
  const f = providerFree(1);
  const verify = createLegacyFactVerifier([f.evidence]);
  const withClaim = await projectLegacyUsageLocked(
    fakeTx({
      candidates: [f.facts.attempt],
      facts: [f.facts],
      claims: [claimFor(payable(1))],
    }),
    input(),
    verify,
  );
  assert.deepEqual(withClaim, { kind: 'refused', code: 'conflict' });
  const noLane = await projectLegacyUsageLocked(
    fakeTx({ candidates: [f.facts.attempt], facts: [f.facts], lane: null }),
    input(),
    verify,
  );
  assert.deepEqual(noLane, { kind: 'refused', code: 'invalid-history' });
  const future = await projectLegacyUsageLocked(
    fakeTx({ candidates: [f.facts.attempt], facts: [f.facts] }),
    { ...input(), dbNowMs: DISPATCH.getTime() - 1 },
    verify,
  );
  assert.deepEqual(future, { kind: 'refused', code: 'invalid-history' });
});

test('duplicate attempt IDs conflict and more than 10000 candidates refuse', async () => {
  const p = payable(1);
  const verify = createLegacyFactVerifier([p.evidence]);
  const dup = await projectLegacyUsageLocked(
    fakeTx({ candidates: [p.facts.attempt, p.facts.attempt], facts: [p.facts] }),
    input(),
    verify,
  );
  assert.deepEqual(dup, { kind: 'refused', code: 'conflict' });
  const many = await projectLegacyUsageLocked(
    fakeTx({ candidates: Array.from({ length: 10_001 }, () => p.facts.attempt) }),
    input(),
    verify,
  );
  assert.deepEqual(many, { kind: 'refused', code: 'invalid-history' });
});

test('null story refuses for story scope; unsent predicate is exact', async () => {
  const nullStory = attempt(1, { storyId: null });
  const story = await projectLegacyUsageLocked(
    fakeTx({ candidates: [nullStory] }),
    input(definition({ scope: 'story' }), 'story'),
    createLegacyFactVerifier([]),
  );
  assert.deepEqual(story, { kind: 'refused', code: 'invalid-history' });

  const unsent = attempt(2, {
    state: 'unsent',
    dispatchedAt: null,
    chargedMicrousd: 0n,
    providerId: null,
  });
  const verify = createLegacyFactVerifier([]);
  const good = await projectLegacyUsageLocked(fakeTx({ candidates: [unsent] }), input(), verify);
  assert.deepEqual(good, { kind: 'ok', value: [] });
  for (const bad of [
    { ...unsent, chargedMicrousd: 1n },
    { ...unsent, dispatchedAt: DISPATCH },
    { ...unsent, providerId: 'gen-2' },
  ] as Att[]) {
    const refused = await projectLegacyUsageLocked(fakeTx({ candidates: [bad] }), input(), verify);
    assert.deepEqual(refused, { kind: 'refused', code: 'invalid-history' });
  }
  const contradicted = await projectLegacyUsageLocked(
    fakeTx({ candidates: [unsent], claims: [claimFor(payable(2))] }),
    input(),
    verify,
  );
  assert.deepEqual(contradicted, { kind: 'refused', code: 'invalid-history' });
});
