import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import { computePlanHash } from '../../../src/authority/authority.js';
import type { PartialFacts } from '../../../src/contracts.js';
import { sha256CanonicalJson } from '../../../src/encoding.js';
import {
  classificationFromOperationPlan,
  validateNewSettledFactLocked,
} from '../../../src/history/new-history.js';
import { inferenceGenerationClaim } from '../../../src/schema/allocations.js';
import type { inferenceAttempt, inferenceOperation } from '../../../src/schema/operations.js';

type Op = typeof inferenceOperation.$inferSelect;
type Att = typeof inferenceAttempt.$inferSelect;
type Claim = typeof inferenceGenerationClaim.$inferSelect;

const OP_ID = '11111111-1111-4111-8111-111111111111';
const ATT_ID = '22222222-2222-4222-8222-222222222222';
const ACCOUNT = '33333333-3333-4333-8333-333333333333';
const STORY = '44444444-4444-4444-8444-444444444444';
const NS = '55555555-5555-4555-8555-555555555555';
const GRANT = '66666666-6666-4666-8666-666666666666';
const PLATFORM = '77777777-7777-4777-8777-777777777777';
const DISPATCH_MS = Date.parse('2026-01-01T00:00:10.000Z');
const NOW_MS = Date.parse('2026-01-01T00:01:00.000Z');
const WIRE = 'ab'.repeat(32);
const ROUTE_HASH = 'cd'.repeat(32);
const OBS = 'ef'.repeat(32);
const OBS2 = '12'.repeat(32);

const classification = {
  capability: 'text.generate',
  route: 'writer-scene',
  model: 'model',
  provider: 'provider',
  purpose: 'writer-scene',
  accountId: ACCOUNT,
  storyId: STORY,
} as const;

const BASE: PartialFacts = {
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

type Options = {
  transport?: 'completion' | 'lookup';
  outcome?: 'delivered' | 'failed-known-usage';
  kind?: 'known-valid' | 'known-invalid' | 'unknown';
  stored?: PartialFacts;
  provPartial?: PartialFacts;
  digestOf?: PartialFacts;
  claims?: 'one' | 'none' | 'crossed' | 'badhash';
  planHashOverride?: string;
  dispatchAtMs?: number;
  receiptWire?: string;
  conflictEvidence?: unknown;
};

function build(options: Options = {}) {
  const transport = options.transport ?? 'completion';
  const outcome = options.outcome ?? 'delivered';
  const kind = options.kind ?? (outcome === 'delivered' ? 'known-valid' : 'known-invalid');
  const stored = options.stored ?? BASE;
  const provPartial = options.provPartial ?? stored;
  const plan = { schemaVersion: 1, classification };
  const planHash = computePlanHash(plan as never);
  const operation = {
    id: OP_ID,
    accountId: ACCOUNT,
    storyId: STORY,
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
  } as unknown as Op;
  const dispatchAtMs = options.dispatchAtMs ?? DISPATCH_MS;
  const dispatchReceipt = {
    schemaVersion: 1,
    operationId: OP_ID,
    attemptId: ATT_ID,
    ordinal: 1,
    dispatchAtMs: DISPATCH_MS,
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
  const finalFacts = options.digestOf ?? stored;
  const result =
    outcome === 'delivered'
      ? {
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
        }
      : null;
  const resultHash = result === null ? null : sha256CanonicalJson(result);
  const receipt = {
    schemaVersion: 1,
    observationDigest: transport === 'completion' ? OBS : OBS2,
    transport,
    wireHash: options.receiptWire ?? WIRE,
    observationKind: kind,
    dispatchHash,
    factsDigest: sha256CanonicalJson(finalFacts),
    resultHash,
    failureCode: outcome === 'delivered' ? null : 'provider-error',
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
    dispatchAt: new Date(dispatchAtMs),
    dispatchReceipt,
    dispatchHash,
    receipt,
    receiptHash: sha256CanonicalJson(receipt),
    result,
    resultHash,
    partialEvidence: stored,
    conflictEvidence: options.conflictEvidence ?? null,
    outcome,
    failureCode: receipt.failureCode,
  } as unknown as Att;
  const provenance = {
    schemaVersion: 1,
    transport: 'completion',
    wireHash: WIRE,
    attemptId: ATT_ID,
    observationDigest: OBS,
    partial: provPartial,
  };
  const claim = {
    issuerNamespace: stored.issuer!,
    externalGenerationId: Buffer.from(stored.externalGenerationId!, 'utf8'),
    legacyAttemptId: null,
    attemptId: options.claims === 'crossed' ? OP_ID : ATT_ID,
    observedAt: new Date(DISPATCH_MS),
    provenance,
    correlationHash:
      options.claims === 'badhash' ? '00'.repeat(32) : sha256CanonicalJson(provenance),
  } as unknown as Claim;
  const rows = options.claims === 'none' ? [] : [claim];
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          limit: async () => {
            assert.equal(table, inferenceGenerationClaim);
            return rows;
          },
        }),
      }),
    }),
  } as unknown as Transaction;
  return { tx, attempt, operation };
}

async function run(options: Options = {}) {
  const { tx, attempt, operation } = build(options);
  return validateNewSettledFactLocked(tx, attempt, operation, NOW_MS);
}

function assertInvalid(result: Awaited<ReturnType<typeof run>>) {
  assert.deepEqual(result, { kind: 'refused', code: 'invalid-history' });
}

test('delivered completion yields exact classification, dispatch and actual vector', async () => {
  const result = await run();
  assert.equal(result.kind, 'ok');
  if (result.kind !== 'ok') return;
  assert.deepEqual(result.value.classification, classification);
  assert.equal(result.value.dispatchAtMs, DISPATCH_MS);
  assert.deepEqual(result.value.actual, {
    requests: 1n,
    input_tokens: 10n,
    generated_tokens: 5n,
    microusd: 100n,
    background_jobs: 0n,
  });
});

test('failed-known-usage completion keeps the charged fact without a result', async () => {
  const result = await run({ outcome: 'failed-known-usage' });
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') assert.equal(result.value.actual.microusd, 100n);
});

test('earlier incomplete claim plus later lookup with enriched nullable fields', async () => {
  const enriched = { ...BASE, reasoningTokens: 3, calculatedMicrousd: '100' };
  const result = await run({
    transport: 'lookup',
    outcome: 'failed-known-usage',
    stored: enriched,
    provPartial: BASE,
  });
  assert.equal(result.kind, 'ok');
});

test('lookup digest over final facts lacking a nullable field stored by later enrichment', async () => {
  const enriched = { ...BASE, cachedRead: 4 };
  const result = await run({
    transport: 'lookup',
    outcome: 'failed-known-usage',
    stored: enriched,
    provPartial: BASE,
    digestOf: BASE,
  });
  assert.equal(result.kind, 'ok');
});

test('factsDigest reconstruction covers the 16-candidate maximum', async () => {
  const full: PartialFacts = {
    ...BASE,
    reasoningTokens: 2,
    cachedRead: 3,
    cachedWrite: 4,
    calculatedMicrousd: '100',
  };
  const subset = { ...full, reasoningTokens: null, cachedWrite: null };
  const result = await run({
    transport: 'lookup',
    outcome: 'failed-known-usage',
    stored: full,
    provPartial: BASE,
    digestOf: subset,
  });
  assert.equal(result.kind, 'ok');
  // Not any retained-or-null subset: digest of an unrelated value refuses.
  assertInvalid(
    await run({
      transport: 'lookup',
      outcome: 'failed-known-usage',
      stored: full,
      provPartial: BASE,
      digestOf: { ...full, reasoningTokens: 1 },
    }),
  );
});

test('completion does not search nullable fields', async () => {
  const enriched = { ...BASE, reasoningTokens: 3 };
  assertInvalid(await run({ stored: enriched, provPartial: enriched, digestOf: BASE }));
});

test('changed charge, dispatch time and crossed plan or wire refuse', async () => {
  assertInvalid(
    await run({ stored: { ...BASE, chargedMicrousd: '101' }, digestOf: BASE }),
  );
  const { tx, attempt, operation } = build();
  const shifted = { ...attempt, dispatchAt: new Date(DISPATCH_MS + 1) } as Att;
  assertInvalid(await validateNewSettledFactLocked(tx, shifted, operation, NOW_MS));
  assertInvalid(await run({ planHashOverride: 'ff'.repeat(32) }));
  assertInvalid(await run({ receiptWire: '99'.repeat(32) }));
});

test('future dispatch instant refuses', async () => {
  const { tx, attempt, operation } = build();
  assertInvalid(await validateNewSettledFactLocked(tx, attempt, operation, DISPATCH_MS - 1));
});

test('changed partial, missing, crossed and badly hashed claim refuse', async () => {
  assertInvalid(
    await run({ stored: { ...BASE, inputTokens: 11, totalTokens: 16 }, provPartial: BASE }),
  );
  assertInvalid(await run({ claims: 'none' }));
  assertInvalid(await run({ claims: 'crossed' }));
  assertInvalid(await run({ claims: 'badhash' }));
  assertInvalid(await run({ conflictEvidence: { schemaVersion: 1 } }));
});

test('unknown observation refuses even when classification would not match any selector', async () => {
  assertInvalid(await run({ kind: 'unknown', outcome: 'failed-known-usage' }));
});

test('invalid evidence refuses before any selector filtering', async () => {
  const { tx, attempt, operation } = build({ claims: 'none' });
  const other = {
    ...operation,
    plan: { schemaVersion: 1, classification: { ...classification, route: 'other' } },
    routeId: 'other',
  } as Op;
  assertInvalid(await validateNewSettledFactLocked(tx, attempt, other, NOW_MS));
});

test('classificationFromOperationPlan requires matching hash and operation identity', () => {
  const { operation } = build();
  assert.deepEqual(classificationFromOperationPlan(operation), classification);
  assert.equal(
    classificationFromOperationPlan({ ...operation, routeId: 'x' } as Op),
    null,
  );
  assert.equal(
    classificationFromOperationPlan({ ...operation, purpose: 'x' } as Op),
    null,
  );
  assert.equal(
    classificationFromOperationPlan({ ...operation, planHash: '00'.repeat(32) } as Op),
    null,
  );
});
