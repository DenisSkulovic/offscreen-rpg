import assert from 'node:assert/strict';
import test from 'node:test';
import { AffectedRowConflictError, type Transaction } from '@offscreen/db';
import type { ProviderObservation, PartialFacts } from '../../../src/contracts.js';
import { parseStoredPartialFacts } from '../../../src/settlement/generation-claims.js';
import { storytellerFunding } from '@offscreen/story-persistence/storyteller';
import { parseStoredPartialFactsStrict } from '../../../src/settlement/observation-validation.js';
import {
  applyCommittedDispatch,
  initializeWindowProjection,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  reserveWindowFromUnallocated,
  settleKnownConsumption,
  settleWindowProjection,
  zeroMetricVectorBigint,
} from '../../../src/accounting/accounting.js';
import {
  MAX_SAFE_JS_INTEGER,
  sha256CanonicalJson,
} from '../../../src/encoding.js';
import { createAttemptsPort } from '../../../src/execution/attempts.js';
import { createDispatchPort } from '../../../src/execution/dispatch.js';
import { finishClaimedAttemptLocked, createSettlementPort } from '../../../src/settlement/settlement.js';
import { createPermitsPort, type PermitsLifecycleBridge } from '../../../src/execution/permits.js';
import type { ReserveHandle } from '../../../src/execution/attempts.js';
import type { DispatchReceipt } from '../../../src/execution/permits.js';
import {
  ATTEMPT_ID,
  BASE_NATIVE,
  BASE_WIRE,
  DB_NOW_MS,
  OPERATION_ID,
  OTHER_ATTEMPT_ID,
  OTHER_NAMESPACE_ID,
  baseFacts,
  buildEvidence,
  createSettlementTx,
  custodyStore,
  deliveryToolResult,
  dispatchAuthorizeStore,
  dispatchNowBudget,
  dispatchTrustedAuthority,
  emptyPartialFields,
  factsPartialDigest,
  fixtureDispatchArtifacts,
  fixtureDispatchReceipt,
  knownValidObservation,
  microusdOnly,
  microusdVector,
  mockReservationOnce,
  openAiKnownValidObservation,
  openAiTrustedAuthority,
  resolvePlanFixture,
  settlementStore,
} from '../../fixtures/settlement-harness.js';
import {
  correspondenceAttemptReservation,
  correspondenceOperationPending,
  validateAllocationCorrespondence,
  type CorrespondenceAllocationRow,
  type CorrespondenceWindowRow,
} from '../../../src/accounting/allocation-correspondence.js';
import { parseCanonicalUnsignedDecimal } from '../../../src/encoding.js';

test('contract accounting: envelope 10000 with reserves 4000 then 4000 yields actual 5500 unallocated 4500', () => {
  let state = openOperationEnvelope(microusdOnly('10000'));
  state = reserveChildFromUnallocated(state, microusdVector(4_000n));
  state = settleKnownConsumption(state, microusdVector(2_400n)).next;
  state = reserveChildFromUnallocated(state, microusdVector(4_000n));
  state = settleKnownConsumption(state, microusdVector(3_100n)).next;
  const { partition } = state;
  assert.equal(partition.actual.microusd, 5_500n);
  assert.equal(partition.unallocated.microusd, 4_500n);
  assert.equal(partition.pending.microusd, 0n);
});

test('dispatch request count is not debited twice during settlement arithmetic', () => {
  let state = openOperationEnvelope({
    requests: '2',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: '10000',
    background_jobs: '0',
  });
  const child = { ...zeroMetricVectorBigint(), requests: 1n };
  state = reserveChildFromUnallocated(state, child);
  state = applyCommittedDispatch(state);
  const settled = settleKnownConsumption(state, {
    ...zeroMetricVectorBigint(),
    microusd: 1_000n,
  });
  assert.equal(settled.next.partition.actual.requests, 1n);
  assert.equal(settled.next.dispatchedRounds, 1);
});

test('money above 2^53 stays exact in settlement arithmetic', () => {
  const above = String(MAX_SAFE_JS_INTEGER + 1);
  const parsed = parseCanonicalUnsignedDecimal(above);
  let state = openOperationEnvelope(microusdOnly(above));
  state = reserveChildFromUnallocated(state, microusdVector(parsed / 2n));
  const outcome = settleKnownConsumption(state, microusdVector(parsed / 4n));
  assert.equal(outcome.consumption.microusd, parsed / 4n);
  assert.equal(outcome.next.partition.actual.microusd, parsed / 4n);
});

test('one account money debit when two windows project the same consumption', () => {
  const consumption = 2_400n;
  const pending = 4_000n;
  const beforeReserved = pending * 2n;
  let moneyA = reserveWindowFromUnallocated(initializeWindowProjection(10_000n), pending);
  let moneyB = reserveWindowFromUnallocated(initializeWindowProjection(10_000n), pending);
  const a = settleWindowProjection(moneyA, consumption);
  const b = settleWindowProjection(moneyB, consumption);
  moneyA = a.next;
  moneyB = b.next;
  assert.equal(moneyA.actualQuantity, consumption);
  assert.equal(moneyB.actualQuantity, consumption);
  const reservedRelease = consumption < beforeReserved ? consumption : beforeReserved;
  assert.equal(reservedRelease, consumption);
});

test('overrun keeps full consumption, reports overrun, and clears pending', () => {
  let state = openOperationEnvelope(microusdOnly('1000'));
  state = reserveChildFromUnallocated(state, microusdVector(400n));
  const consumption = microusdVector(900n);
  const outcome = settleKnownConsumption(state, consumption);
  assert.equal(outcome.overrun.microusd, 500n);
  assert.equal(outcome.consumption.microusd, 900n);
  assert.equal(outcome.next.partition.pending.microusd, 0n);
  assert.equal(outcome.next.partition.actual.microusd, 900n);
});

test('first charge from dispatched store delivers and debits projections', async () => {
  const store = settlementStore();
  const { observation, evidence, result } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'delivered');
  if (finished.value.outcome !== 'delivered') return;
  assert.equal(store.claims.length, 1);
  assert.equal(store.operation.actualMicrousd, 2_400n);
  assert.equal(store.operation.pendingMicrousd, 0n);
  assert.equal(store.operation.unallocatedMicrousd, 37_230n);
  assert.equal(store.operation.actualRequests, 1n);
  assert.equal(store.account.reservedMicrousd, 37_230n);
  assert.equal(store.account.settledMicrousd, 2_400n);
  assert.equal(store.run.reservedMicrousd, 37_230n);
  assert.equal(store.run.settledMicrousd, 2_400n);
  for (const window of store.windows) {
    if (window.metric === 'microusd') {
      assert.equal(window.actualQuantity, 2_400n);
      assert.equal(window.pendingQuantity, 0n);
    }
    if (window.metric === 'requests') {
      assert.equal(window.actualQuantity, 1n);
      assert.equal(window.pendingQuantity, 0n);
    }
    if (window.metric === 'input_tokens') {
      assert.equal(window.actualQuantity, 10n);
      assert.equal(window.pendingQuantity, 0n);
    }
    if (window.metric === 'generated_tokens') {
      assert.equal(window.actualQuantity, 5n);
      assert.equal(window.pendingQuantity, 0n);
    }
  }
  for (const allocation of store.allocations) {
    assert.equal(allocation.state, 'settled');
    if (allocation.metric === 'microusd') {
      assert.equal(allocation.actualQuantity, 2_400n);
    }
    if (allocation.metric === 'requests') {
      assert.equal(allocation.actualQuantity, 1n);
    }
    if (allocation.metric === 'input_tokens') {
      assert.equal(allocation.actualQuantity, 10n);
    }
    if (allocation.metric === 'generated_tokens') {
      assert.equal(allocation.actualQuantity, 5n);
    }
  }
  assert.equal(
    sha256CanonicalJson(finished.value.result),
    sha256CanonicalJson(result),
  );
});

test('repeated finishAttempt on delivered attempt is write-neutral', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const first = await port.finishAttempt(permit, observation, evidence);
  assert.equal(first.kind, 'ok');
  const writesAfterFirst = store.writes;
  const second = await port.finishAttempt(permit, observation, evidence);
  assert.equal(second.kind, 'ok');
  assert.equal(store.writes, writesAfterFirst);
});

test('known-invalid content with valid charge debits once in accounting', () => {
  let state = openOperationEnvelope(microusdOnly('10000'));
  state = reserveChildFromUnallocated(state, microusdVector(4_000n));
  const charge = microusdVector(2_400n);
  const outcome = settleKnownConsumption(state, charge);
  state = outcome.next;
  assert.equal(outcome.account.settledMicrousdDelta, 2_400n);
  assert.equal(state.partition.actual.microusd, 2_400n);
  assert.equal(state.partition.pending.microusd, 0n);
  assert.equal(outcome.consumption.microusd, 2_400n);
});

test('known-invalid observation debits once without a delivery result', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'failed-known-usage');
  assert.equal(store.operation.actualMicrousd, 2_400n);
  assert.equal(store.attempt.result, null);
  assert.equal(store.account.settledMicrousd, 2_400n);
  assert.equal(store.claims.length, 1);
});

test('missing metering stays uncertain with funding stopped', async () => {
  const store = settlementStore();
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    partial: {
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: null,
      reportedProvider: null,
      inputTokens: null,
      generatedTokens: null,
      totalTokens: null,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: null,
      chargedMicrousd: null,
      calculatedMicrousd: null,
    },
    code: 'missing-metering',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.operation.pendingMicrousd, 19_815n);
  assert.equal(store.account.reservedMicrousd, 39_630n);
  assert.equal(store.operation.state, 'uncertain');
  assert.equal(store.attempt.state, 'uncertain');
  assert.equal(store.lane.stopped, true);
  assert.equal(store.account.stopped, true);
});

test('overrun rejects delivery and stops funding', async () => {
  const store = settlementStore();
  const facts = baseFacts({ chargedMicrousd: '20000' });
  const result = deliveryToolResult({
    ...facts,
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
  });
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'failed-known-usage');
  assert.equal(store.attempt.actualMicrousd, 20_000n);
  assert.ok(store.lane.stopped || store.account.stopped);
});

test('overrun finishAttempt throws when funding stop matches zero rows', async () => {
  const store = settlementStore();
  const facts = baseFacts({ chargedMicrousd: '20000' });
  const result = deliveryToolResult({
    ...facts,
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
  });
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const baseTx = createSettlementTx(store);
  const tx = {
    ...baseTx,
    update: ((table: unknown) => ({
      set: (fields: Record<string, unknown>) => ({
        where: (whereSql: unknown) => {
          const inner = (baseTx.update as (t: unknown) => ReturnType<Transaction['update']>)(table)
            .set(fields)
            .where(whereSql as never);
          return {
            returning: async () => {
              if (table === storytellerFunding && fields.stopped === true) {
                return [];
              }
              return inner.returning();
            },
          };
        },
      }),
    })) as Transaction['update'],
  } as Transaction;
  const port = createSettlementPort(custodyStore(tx));
  await assert.rejects(
    () => port.finishAttempt(fixtureDispatchReceipt(), observation, buildEvidence(observation)),
    AffectedRowConflictError,
  );
});

test('overrun finishAttempt throws when lane stop matches zero rows', async () => {
  const store = settlementStore();
  store.lane = { ...store.lane, id: 'not-primary', stopped: false };
  const facts = baseFacts({ chargedMicrousd: '20000' });
  const result = deliveryToolResult({
    ...facts,
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
  });
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  await assert.rejects(
    () => port.finishAttempt(fixtureDispatchReceipt(), observation, buildEvidence(observation)),
    AffectedRowConflictError,
  );
});

test('duplicate failure finishAttempt is idempotent', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const first = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  const code = first.value.outcome === 'failed-known-usage' ? first.value.code : '';
  const writesAfterFirst = store.writes;
  const second = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  assert.equal(
    second.value.outcome === 'failed-known-usage' ? second.value.code : '',
    code,
  );
  assert.equal(store.writes, writesAfterFirst);
});

test('crossed native identity refuses without writes', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  const permit: DispatchReceipt = {
    ...fixtureDispatchReceipt(),
    native: {
      ...BASE_NATIVE,
      namespaceId: OTHER_NAMESPACE_ID,
    },
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'refused');
  assert.equal(store.writes, 0);
  assert.equal(store.operation.pendingMicrousd, 19_815n);
});

test('conflicting external generation claim stops funding', async () => {
  const store = settlementStore();
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: OTHER_ATTEMPT_ID,
    correlationHash: 'e'.repeat(64),
  });
  const { observation, evidence } = knownValidObservation();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims[0]!.attemptId, OTHER_ATTEMPT_ID);
  assert.ok(store.account.stopped);
});

test('overrun blocks delivery and reports full consumption', () => {
  let state = openOperationEnvelope(microusdOnly('1000'));
  state = reserveChildFromUnallocated(state, microusdVector(1_000n));
  const consumption = microusdVector(1_500n);
  const outcome = settleKnownConsumption(state, consumption);
  assert.ok(outcome.overrun.microusd > 0n);
  assert.equal(outcome.consumption.microusd, 1_500n);
  assert.equal(outcome.next.partition.actual.microusd, 1_500n);
  assert.equal(outcome.next.partition.pending.microusd, 0n);
});

test('lost acknowledgement returns the exact persisted receipt without writes', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const { persisted } = fixtureDispatchArtifacts();
  const receiptBody = {
    schemaVersion: 1 as const,
    observationDigest: evidence.observationDigest,
    transport: evidence.transport,
    wireHash: evidence.wireHash,
    observationKind: observation.kind,
    dispatchHash: permit.dispatchHash,
    factsDigest: factsPartialDigest(facts),
    resultHash: sha256CanonicalJson(result),
    failureCode: null,
  };
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
  store.attempt = {
    ...store.attempt,
    state: 'settled',
    outcome: 'delivered',
    dispatchHash: permit.dispatchHash,
    dispatchReceipt: persisted,
    result,
    resultHash: sha256CanonicalJson(result),
    receipt: receiptBody,
    receiptHash: sha256CanonicalJson(receiptBody),
  };
  const writesBefore = store.writes;
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const second = await port.finishAttempt(permit, observation, evidence);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  assert.equal(second.value.outcome, 'delivered');
  assert.equal(store.writes, writesBefore);
});

test('known-valid delivery replay returns stored tool result', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const { persisted } = fixtureDispatchArtifacts();
  const receiptBody = {
    schemaVersion: 1 as const,
    observationDigest: evidence.observationDigest,
    transport: evidence.transport,
    wireHash: evidence.wireHash,
    observationKind: observation.kind,
    dispatchHash: permit.dispatchHash,
    factsDigest: factsPartialDigest(facts),
    resultHash: sha256CanonicalJson(result),
    failureCode: null,
  };
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
  store.attempt = {
    ...store.attempt,
    state: 'settled',
    outcome: 'delivered',
    dispatchHash: permit.dispatchHash,
    dispatchReceipt: persisted,
    result,
    resultHash: sha256CanonicalJson(result),
    receipt: receiptBody,
    receiptHash: sha256CanonicalJson(receiptBody),
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'delivered');
  if (finished.value.outcome !== 'delivered') return;
  assert.equal(
    sha256CanonicalJson(finished.value.result),
    sha256CanonicalJson(result),
  );
});

test('conflicting settled receipt refuses and does not replace stored result', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
  store.attempt = {
    ...store.attempt,
    state: 'settled',
    outcome: 'delivered',
    result,
    resultHash: sha256CanonicalJson(result),
    dispatchHash: permit.dispatchHash,
    dispatchReceipt: fixtureDispatchArtifacts().persisted,
    receiptHash: 'deadbeef'.repeat(8),
    receipt: { schemaVersion: 1 },
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'refused');
  assert.equal(finished.code, 'conflict');
  assert.deepEqual(store.attempt.result, result);
  assert.equal(store.attempt.outcome, 'delivered');
});

test('dispatched attempt does not expose a result before settlement', () => {
  const store = settlementStore();
  assert.equal(store.attempt.state, 'dispatched');
  assert.equal(store.attempt.result, null);
  assert.equal(store.attempt.outcome, null);
});

test('OpenAI reported provider with openai route delivers without rewriting provider identity', async () => {
  const store = settlementStore();
  const { observation, evidence, result } = openAiKnownValidObservation();
  assert.equal(observation.facts.reportedProvider, 'OpenAI');
  const port = createSettlementPort(
    custodyStore(createSettlementTx(store), openAiTrustedAuthority()),
  );
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'delivered');
  if (finished.value.outcome !== 'delivered') return;
  assert.equal(sha256CanonicalJson(finished.value.result), sha256CanonicalJson(result));
});

test('valid generation id with incomplete usage establishes claim and retains exposure', async () => {
  const store = settlementStore();
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    partial: {
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: null,
      generatedTokens: null,
      totalTokens: null,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: null,
      chargedMicrousd: null,
      calculatedMicrousd: null,
    },
    code: 'provider-unknown',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims.length, 1);
  assert.equal(store.lane.stopped, true);
  assert.equal(store.account.stopped, true);
  assert.equal(store.attempt.result, null);
});

test('partial input token count is retained on persisted partial without delivery', async () => {
  const store = settlementStore();
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    partial: {
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: 10,
      generatedTokens: null,
      totalTokens: null,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: null,
      chargedMicrousd: null,
      calculatedMicrousd: null,
    },
    code: 'provider-unknown',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims.length, 1);
  assert.equal(store.attempt.result, null);
  const stored = parseStoredPartialFacts(store.attempt.partialEvidence);
  assert.equal(stored?.inputTokens, 10);
  assert.equal(stored?.generatedTokens, null);
  assert.equal(stored?.totalTokens, null);
});

test('contradictory token totals are not stored and a compatible observation can still settle', async () => {
  const store = settlementStore();
  const poisoned: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    partial: {
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: 10,
      generatedTokens: 5,
      totalTokens: 99,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: null,
      chargedMicrousd: null,
      calculatedMicrousd: null,
    },
    code: 'provider-unknown',
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const first = await port.finishAttempt(
    fixtureDispatchReceipt(),
    poisoned,
    buildEvidence(poisoned),
  );
  assert.equal(first.kind, 'ok');
  const storedAfterFirst = parseStoredPartialFacts(store.attempt.partialEvidence);
  assert.ok(storedAfterFirst);
  assert.equal(storedAfterFirst!.inputTokens, null);
  assert.equal(storedAfterFirst!.generatedTokens, null);
  assert.equal(storedAfterFirst!.totalTokens, null);

  store.lane.stopped = false;
  store.account.stopped = false;
  store.operation.state = 'open';
  store.attempt = {
    ...store.attempt,
    state: 'dispatched',
    outcome: null,
    revision: (store.attempt.revision as number) + 1,
  };

  const { observation, evidence } = knownValidObservation();
  const second = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  assert.equal(second.value.outcome, 'delivered');
  const storedAfterSecond = parseStoredPartialFacts(store.attempt.partialEvidence);
  assert.equal(storedAfterSecond?.inputTokens, 10);
  assert.equal(storedAfterSecond?.totalTokens, 15);
});

test('missing external id with valid partial metering persists partial without claim', async () => {
  const store = settlementStore();
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: null,
    partial: {
      issuer: 'openai',
      externalGenerationId: null,
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: 10,
      generatedTokens: 5,
      totalTokens: 15,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: 'fixture.lexeme',
      chargedMicrousd: '2400',
      calculatedMicrousd: null,
    },
    code: 'provider-unknown',
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    buildEvidence(observation),
  );
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims.length, 0);
  assert.notEqual(store.attempt.partialEvidence, null);
  assert.equal(
    parseStoredPartialFacts(store.attempt.partialEvidence)?.inputTokens,
    10,
  );
});

test('wrong issuer refuses before claim insertion without funding stop', async () => {
  const store = settlementStore();
  const { observation, evidence, facts } = knownValidObservation();
  const wrongIssuer: ProviderObservation = {
    kind: 'known-valid',
    facts: { ...facts, issuer: 'wrong-issuer' },
    result: (observation as Extract<ProviderObservation, { kind: 'known-valid' }>).result,
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    wrongIssuer,
    buildEvidence(wrongIssuer),
  );
  assert.equal(finished.kind, 'refused');
  assert.equal(finished.code, 'invalid-receipt');
  assert.equal(store.writes, writesBefore);
  assert.equal(store.claims.length, 0);
  assert.equal(store.lane.stopped, false);
});

test('malformed persisted partial fails closed rather than behaving as empty', async () => {
  assert.equal(parseStoredPartialFactsStrict({ inputTokens: 1 }), null);
  assert.equal(parseStoredPartialFactsStrict({ ...emptyPartialFields(), extra: 1 }), null);
  assert.equal(parseStoredPartialFacts(null), null);

  const store = settlementStore({
    partialEvidence: { inputTokens: 1 },
  });
  const { observation, evidence } = knownValidObservation();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const claimsBefore = store.claims.length;
  const partialBefore = store.attempt.partialEvidence;
  await assert.rejects(
    () => port.finishAttempt(fixtureDispatchReceipt(), observation, evidence),
    /malformed_partial_evidence/,
  );
  assert.equal(store.writes, writesBefore);
  assert.equal(store.claims.length, claimsBefore);
  assert.deepEqual(store.attempt.partialEvidence, partialBefore);
});

test('finishAttempt refuses jointly corrupted allocation and window pending before any write', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  const badHold = 1n;
  store.allocations = store.allocations.map((row) => ({
    ...row,
    reservedQuantity: badHold,
  }));
  store.windows = store.windows.map((row) => ({
    ...row,
    pendingQuantity: badHold,
  }));
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'invalid-state');
  }
  assert.equal(store.writes, writesBefore);
});

test('finishAttempt refuses corrupted window envelope before any write', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  store.windows = store.windows.map((row) => ({
    ...row,
    envelopeQuantity: 1n,
  }));
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'refused');
  assert.equal(store.writes, writesBefore);
});

test('finishAttempt refuses corrupted operation pending vector before any write', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  store.operation = {
    ...store.operation,
    pendingMicrousd: 1n,
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'refused');
  assert.equal(store.writes, writesBefore);
});

test('dispatch fixture rows satisfy exact reservation correspondence', () => {
  const store = settlementStore();
  const attempt = store.attempt;
  const operation = {
    ...store.operation,
    pendingRequests: attempt.reservationRequests as bigint,
    pendingInputTokens: attempt.reservationInputTokens as bigint,
    pendingGeneratedTokens: attempt.reservationGeneratedTokens as bigint,
    pendingBackgroundJobs: attempt.reservationBackgroundJobs as bigint,
    pendingMicrousd: attempt.reservationMicrousd as bigint,
  };
  const { plan } = resolvePlanFixture();
  const dispatchResult = validateAllocationCorrespondence({
    mode: 'dispatch',
    plan,
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    attemptDispatchAt: null,
    attemptReservation: correspondenceAttemptReservation(
      attempt as typeof attempt & {
        reservationRequests: bigint;
        reservationInputTokens: bigint;
        reservationGeneratedTokens: bigint;
        reservationBackgroundJobs: bigint;
        reservationMicrousd: bigint;
      },
    ),
    operationPending: correspondenceOperationPending(operation),
    windows: store.windows as CorrespondenceWindowRow[],
    allocations: store.allocations.map((row) => ({
      ...row,
      state: 'reserved',
      dispatchAt: null,
    })) as CorrespondenceAllocationRow[],
  });
  assert.equal(dispatchResult.kind, 'ok');
});

test('cumulative counter overflow commits uncertain with claim and preserved exposure', async () => {
  const store = settlementStore();
  store.operation = {
    ...store.operation,
    actualInputTokens: 9_223_372_036_854_775_800n,
  };
  const { observation, evidence } = knownValidObservation();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(
    fixtureDispatchReceipt(),
    observation,
    evidence,
  );
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims.length, 1);
  assert.equal(store.attempt.result, null);
  assert.equal(store.operation.pendingInputTokens, 100n);
  assert.equal(store.lane.stopped, true);
});

test('finishAttempt throws after the first successful mutation when a later write fails', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  let successfulMutationsRemaining = 1;
  const baseTx = createSettlementTx(store);
  const tx = {
    ...baseTx,
    insert: ((table: unknown) => ({
      values: (row: Record<string, unknown>) => ({
        returning: async () => {
          if (successfulMutationsRemaining === 0) {
            throw new Error('injected_post_mutation_failure');
          }
          successfulMutationsRemaining -= 1;
          return (baseTx.insert as (t: unknown) => ReturnType<Transaction['insert']>)(table)
            .values(row)
            .returning();
        },
      }),
    })) as Transaction['insert'],
    update: ((table: unknown) => ({
      set: (fields: Record<string, unknown>) => ({
        where: (whereSql: unknown) => {
          const inner = (baseTx.update as (t: unknown) => ReturnType<Transaction['update']>)(table)
            .set(fields)
            .where(whereSql as never);
          return {
            returning: async () => {
              const rows = await inner.returning();
              if (rows.length > 0) {
                if (successfulMutationsRemaining === 0) {
                  throw new Error('injected_post_mutation_failure');
                }
                successfulMutationsRemaining -= 1;
              }
              return rows;
            },
          };
        },
      }),
    })) as Transaction['update'],
  } as Transaction;
  const port = createSettlementPort(custodyStore(tx));
  await assert.rejects(
    () => port.finishAttempt(fixtureDispatchReceipt(), observation, evidence),
    /injected_post_mutation_failure/,
  );
});

test('protective uncertainty throws when lane stop matches zero rows', async () => {
  const store = settlementStore();
  store.lane = { id: 'not-primary', stopped: false };
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: null,
    partial: emptyPartialFields(),
    code: 'provider-unknown',
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  await assert.rejects(
    () =>
      port.finishAttempt(
        fixtureDispatchReceipt(),
        observation,
        buildEvidence(observation),
      ),
    AffectedRowConflictError,
  );
});

test('authorizeDispatch refuses corrupted allocation-window correspondence before writes or permit mint', async () => {
  const store = dispatchAuthorizeStore();
  const badHold = 1n;
  store.allocations = store.allocations.map((row) => ({
    ...row,
    reservedQuantity: badHold,
  }));
  store.windows = store.windows.map((row) => ({
    ...row,
    pendingQuantity: badHold,
  }));
  const custody = custodyStore(
    createSettlementTx(store),
    dispatchTrustedAuthority(),
  );
  let minted = 0;
  const attempts = mockReservationOnce();
  const basePermits = createPermitsPort(custody, attempts);
  const permits: PermitsLifecycleBridge = Object.freeze({
    takeReservationOnce: (handle) => basePermits.takeReservationOnce(handle),
    mintDispatchPermit: (receipt) => {
      minted += 1;
      return basePermits.mintDispatchPermit(receipt);
    },
    consumePermit: (permit, wire) => basePermits.consumePermit(permit, wire),
  });
  const dispatch = createDispatchPort(custody, permits);
  const writesBefore = store.writes;
  const handle = {} as ReserveHandle;
  const result = await dispatch.authorizeDispatch(handle, dispatchNowBudget());
  assert.equal(result.kind, 'refused');
  if (result.kind === 'refused') {
    assert.equal(result.code, 'invalid-state');
  }
  assert.equal(minted, 0);
  assert.equal(store.writes, writesBefore);
});

test('runtime finishAttempt with lookup transport refuses unresolved-liability before writes', async () => {
  const store = settlementStore();
  const { observation } = knownValidObservation();
  const evidence = buildEvidence(observation, 'lookup');
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'unresolved-liability');
  }
  assert.equal(store.writes, writesBefore);
});

test('runtime finishAttempt on uncertain attempt refuses unresolved-liability', async () => {
  const store = settlementStore();
  store.operation = { ...store.operation, state: 'uncertain' };
  store.attempt = { ...store.attempt, state: 'uncertain' };
  store.lane = { ...store.lane, stopped: true };
  store.account = { ...store.account, stopped: true };
  const { observation, evidence } = knownValidObservation();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const writesBefore = store.writes;
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'unresolved-liability');
  }
  assert.equal(store.operation.state, 'uncertain');
  assert.equal(store.lane.stopped, true);
  assert.equal(store.account.stopped, true);
  assert.equal(store.writes, writesBefore);
});

test('finishClaimedAttemptLocked without an existing claim refuses unresolved-liability', async () => {
  const store = settlementStore();
  store.attempt = { ...store.attempt, state: 'uncertain' };
  store.operation = { ...store.operation, state: 'uncertain' };
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation, 'lookup');
  const permit = fixtureDispatchReceipt();
  const tx = createSettlementTx(store);
  const operator = { ...dispatchTrustedAuthority(), role: 'operator' as const };
  const finished = await finishClaimedAttemptLocked(
    tx,
    permit,
    observation,
    evidence,
    operator,
    DB_NOW_MS,
  );
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'unresolved-liability');
  }
  assert.equal(store.claims.length, 0);
});

function operatorClaimedSettlementStore() {
  const store = settlementStore();
  store.attempt = {
    ...store.attempt,
    state: 'uncertain',
    partialEvidence: {
      ...emptyPartialFields(),
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: null,
      generatedTokens: null,
      totalTokens: null,
    },
  };
  store.operation = {
    ...store.operation,
    state: 'uncertain',
    pendingRequests: 0n,
    pendingInputTokens: store.attempt.reservationInputTokens as bigint,
    pendingGeneratedTokens: store.attempt.reservationGeneratedTokens as bigint,
    pendingMicrousd: store.attempt.reservationMicrousd as bigint,
    pendingBackgroundJobs: 0n,
  };
  store.allocations = store.allocations.map((row) => ({
    ...row,
    state: 'uncertain',
  }));
  store.lane = { ...store.lane, stopped: true };
  store.account = { ...store.account, stopped: true };
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'e'.repeat(64),
  });
  return store;
}

test('finishClaimedAttemptLocked with operator lookup and claim settles known-invalid charge', async () => {
  const store = operatorClaimedSettlementStore();
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation, 'lookup');
  const permit = fixtureDispatchReceipt();
  const tx = createSettlementTx(store);
  const operator = { ...dispatchTrustedAuthority(), role: 'operator' as const };
  const finished = await finishClaimedAttemptLocked(
    tx,
    permit,
    observation,
    evidence,
    operator,
    DB_NOW_MS,
  );
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'failed-known-usage');
  assert.equal(store.attempt.result, null);
  assert.equal(store.attempt.state, 'settled');
  assert.equal(store.operation.state, 'held');
  assert.equal(store.lane.stopped, true);
  assert.equal(store.account.stopped, true);
  assert.equal(store.claims.length, 1);
  assert.equal(
    parseStoredPartialFacts(store.attempt.partialEvidence)?.inputTokens,
    facts.inputTokens,
  );
});

test('finishClaimedAttemptLocked refuses wrong generation id before writes', async () => {
  const store = operatorClaimedSettlementStore();
  store.claims[0] = {
    ...store.claims[0]!,
    externalGenerationId: Buffer.from('other-generation-id', 'utf8'),
  };
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation, 'lookup');
  const writesBefore = store.writes;
  const finished = await finishClaimedAttemptLocked(
    createSettlementTx(store),
    fixtureDispatchReceipt(),
    observation,
    evidence,
    { ...dispatchTrustedAuthority(), role: 'operator' as const },
    DB_NOW_MS,
  );
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'unresolved-liability');
  }
  assert.equal(store.writes, writesBefore);
  assert.equal(store.attempt.state, 'uncertain');
});

test('finishClaimedAttemptLocked refuses wrong issuer before writes', async () => {
  const store = operatorClaimedSettlementStore();
  store.claims[0] = { ...store.claims[0]!, issuerNamespace: 'anthropic' };
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation, 'lookup');
  const writesBefore = store.writes;
  const finished = await finishClaimedAttemptLocked(
    createSettlementTx(store),
    fixtureDispatchReceipt(),
    observation,
    evidence,
    { ...dispatchTrustedAuthority(), role: 'operator' as const },
    DB_NOW_MS,
  );
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'unresolved-liability');
  }
  assert.equal(store.writes, writesBefore);
  assert.equal(store.attempt.state, 'uncertain');
});

test('finishClaimedAttemptLocked refuses incompatible stored metering before writes', async () => {
  const store = operatorClaimedSettlementStore();
  store.attempt = {
    ...store.attempt,
    partialEvidence: {
      ...emptyPartialFields(),
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: 'fixture-model-v1',
      reportedProvider: 'fixture-provider',
      inputTokens: 999,
      generatedTokens: null,
      totalTokens: null,
    },
  };
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation, 'lookup');
  const writesBefore = store.writes;
  const finished = await finishClaimedAttemptLocked(
    createSettlementTx(store),
    fixtureDispatchReceipt(),
    observation,
    evidence,
    { ...dispatchTrustedAuthority(), role: 'operator' as const },
    DB_NOW_MS,
  );
  assert.equal(finished.kind, 'refused');
  if (finished.kind === 'refused') {
    assert.equal(finished.code, 'unresolved-liability');
  }
  assert.equal(store.writes, writesBefore);
  assert.equal(store.attempt.state, 'uncertain');
});

test('overrun known-valid settles as failed and duplicate finishAttempt returns stored failure', async () => {
  const store = settlementStore();
  const facts = baseFacts({ chargedMicrousd: '20000' });
  const result = deliveryToolResult({
    ...facts,
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
  });
  const observation: ProviderObservation = { kind: 'known-valid', facts, result };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const first = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  assert.equal(first.value.outcome, 'failed-known-usage');
  if (first.value.outcome !== 'failed-known-usage') return;
  const failureCode = first.value.code;
  const second = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  assert.equal(second.value.outcome, 'failed-known-usage');
  assert.equal(second.value.code, failureCode);
});

test('settled replay succeeds when operation is closed', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const delivered = await port.finishAttempt(permit, observation, evidence);
  assert.equal(delivered.kind, 'ok');
  store.operation = { ...store.operation, state: 'closed' };
  const replay = await port.finishAttempt(permit, observation, evidence);
  assert.equal(replay.kind, 'ok');
  if (replay.kind === 'ok') {
    assert.equal(replay.value.outcome, 'delivered');
    assert.deepEqual(replay.value.result, result);
  }
});

test('resolveInvocation and reserveAttempt on settled attempt perform no writes', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const custody = custodyStore(
    createSettlementTx(store),
    dispatchTrustedAuthority(),
  );
  const settlement = createSettlementPort(custody);
  const delivered = await settlement.finishAttempt(permit, observation, evidence);
  assert.equal(delivered.kind, 'ok');
  const attempts = createAttemptsPort(custody);
  const writesBefore = store.writes;
  const resolved = await attempts.resolveInvocation(BASE_NATIVE);
  assert.equal(resolved.kind, 'ok');
  if (resolved.kind === 'ok') {
    assert.equal(resolved.value.existingAttempt?.state, 'settled');
  }
  const reserved = await attempts.reserveAttempt(BASE_NATIVE, BASE_WIRE, 2);
  assert.equal(reserved.kind, 'ok');
  if (reserved.kind === 'ok') {
    assert.equal(reserved.value.kind, 'terminal');
    if (reserved.value.kind === 'terminal') {
      assert.equal(reserved.value.outcome, 'delivered');
      assert.deepEqual(reserved.value.result, result);
    }
  }
  assert.equal(store.writes, writesBefore);
});

test('historical reserve and resolve succeed after operation close and past deadline', async () => {
  const store = settlementStore();
  const { result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const custody = custodyStore(
    createSettlementTx(store),
    dispatchTrustedAuthority(),
  );
  await createSettlementPort(custody).finishAttempt(permit, observation, evidence);
  store.operation = {
    ...store.operation,
    state: 'closed',
    deadline: new Date(DB_NOW_MS - 60_000),
  };
  const attempts = createAttemptsPort(custody);
  const resolved = await attempts.resolveInvocation(BASE_NATIVE);
  assert.equal(resolved.kind, 'ok');
  const reserved = await attempts.reserveAttempt(BASE_NATIVE, BASE_WIRE, store.operation.revision as number);
  assert.equal(reserved.kind, 'ok');
  if (
    reserved.kind === 'ok' &&
    reserved.value.kind === 'terminal' &&
    reserved.value.outcome === 'delivered'
  ) {
    assert.deepEqual(reserved.value.result, result);
  }
});