import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import type {
  CloseRequest,
  NativeRunBinding,
  ProviderObservation,
  TerminalEvidence,
  TrustedAuthority,
} from '../src/contracts.js';
// Cross-package proof loads the built inference lookup from dist at runtime.
// @ts-expect-error resolved from packages/commerce/usage-custody/dist/test after build
import { createStoredClaimLookup } from '../../../../ai/inference/dist/operator-lookup.js';
import { createRecoveryPort, type ClaimedLookupRequest } from '../src/recovery.js';
import { createUsageCustody } from '../src/index.js';
import { sha256CanonicalJson } from '../src/encoding.js';
import {
  ACCOUNT_ID,
  ATTEMPT_ID,
  BASE_NATIVE,
  DB_NOW_MS,
  OPERATION_ID,
  RUN_ID,
  baseFacts,
  createSettlementTx,
  custodyStore,
  dispatchAuthorizeStore,
  type SettlementStore,
  dispatchTrustedAuthority,
  emptyPartialFields,
  settlementStore,
  trustedAuthority,
  openAiRouteAuthority,
} from './fixture/settlement-harness.js';

function extendWhereChain(chain: Record<string, unknown>): Record<string, unknown> {
  if (typeof chain.orderBy !== 'function') {
    return chain;
  }
  const orderBy = chain.orderBy.bind(chain) as (...args: unknown[]) => Promise<unknown[]>;
  return {
    ...chain,
    orderBy: (...args: unknown[]) => {
      const ordered = orderBy(...args);
      return Object.assign(ordered, {
        for: () => ordered,
      });
    },
  };
}

function createRecoveryTx(store: SettlementStore): Transaction {
  const tx = createSettlementTx(store);
  const select = tx.select.bind(tx);
  return Object.assign(tx, {
    select: (projection?: unknown) => {
      const built = select(projection as never);
      return {
        from: (table: unknown) => {
          const fromChain = built.from(table as never) as unknown as Record<
            string,
            unknown
          >;
          if (typeof fromChain.where !== 'function') {
            return fromChain;
          }
          const where = fromChain.where.bind(fromChain) as (
            whereSql?: unknown,
          ) => Record<string, unknown>;
          return {
            ...fromChain,
            where: (whereSql?: unknown) => extendWhereChain(where(whereSql)),
          };
        },
      };
    },
  }) as unknown as Transaction;
}

const RUNTIME_METHODS = [
  'openOperation',
  'resolveInvocation',
  'reserveAttempt',
  'authorizeDispatch',
  'consumePermit',
  'finishAttempt',
  'inspectOperation',
  'closeOperation',
] as const;

function nativeRunBinding(): NativeRunBinding {
  return {
    namespaceId: BASE_NATIVE.namespaceId,
    namespaceName: BASE_NATIVE.namespaceName,
    workflowId: BASE_NATIVE.workflowId,
    runNativeId: BASE_NATIVE.runNativeId,
    workflowType: BASE_NATIVE.workflowType,
    taskQueue: BASE_NATIVE.taskQueue,
  };
}

function terminalEvidence(
  native: NativeRunBinding = nativeRunBinding(),
): TerminalEvidence {
  return Object.freeze({
    native,
    status: 'completed',
    observedAtMs: DB_NOW_MS,
    evidenceDigest: 'ee'.repeat(32),
  });
}

function buildCloseRequest(overrides: Partial<CloseRequest> = {}): CloseRequest {
  return Object.freeze({
    operationId: OPERATION_ID,
    native: nativeRunBinding(),
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    expectedRevision: 1,
    reason: 'terminal',
    ...overrides,
  });
}

function runtimeWithTerminal(
  terminal: TerminalEvidence | null = terminalEvidence(),
): TrustedAuthority {
  return {
    ...dispatchTrustedAuthority(),
    role: 'runtime',
    verifyTerminal: async () => terminal,
  };
}

function operatorAuthority(
  terminal: TerminalEvidence | null = null,
): TrustedAuthority {
  return {
    ...dispatchTrustedAuthority(),
    role: 'operator',
    verifyTerminal: async () => terminal,
  };
}

function recoveryReservedStore() {
  const store = dispatchAuthorizeStore();
  store.operation = {
    ...store.operation,
    admittedAttempts: 1,
  };
  store.run = {
    ...store.run,
    admittedAttempts: 1,
  };
  store.account = { ...store.account, stopped: true };
  store.lane = { ...store.lane, stopped: true };
  return store;
}

function operatorClaimedStore() {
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
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'e'.repeat(64),
  });
  return store;
}

function knownInvalidObservation(
  overrides: Partial<ReturnType<typeof baseFacts>> = {},
): ProviderObservation {
  return {
    kind: 'known-invalid',
    facts: baseFacts(overrides),
    code: 'invalid-content',
  };
}

test('inspectOperation returns bounded view without prompt, result body, or provider payload', async () => {
  const store = recoveryReservedStore();
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
  const port = createRecoveryPort(
    custodyStore(createSettlementTx(store), runtimeWithTerminal()),
  );
  const inspected = await port.inspectOperation(OPERATION_ID);
  assert.equal(inspected.kind, 'ok');
  if (inspected.kind !== 'ok') return;
  const view = inspected.value;
  assert.equal(view.operationId, OPERATION_ID);
  assert.equal(view.accountId, ACCOUNT_ID);
  assert.equal(view.runId, RUN_ID);
  assert.deepEqual(view.native, nativeRunBinding());
  assert.equal(view.state, 'open');
  assert.equal(view.revision, 1);
  assert.equal(typeof view.pendingExposure.microusd, 'string');
  assert.equal(view.hasExclusiveGenerationClaim, true);
  assert.equal(view.safeNextAction, 'close-or-dispatch');
  const keys = Object.keys(view).sort();
  assert.deepEqual(keys, [
    'accountId',
    'hasExclusiveGenerationClaim',
    'native',
    'operationId',
    'ownerId',
    'pendingExposure',
    'revision',
    'runId',
    'safeNextAction',
    'state',
    'storyId',
  ]);
  const serialized = JSON.stringify(view);
  assert.doesNotMatch(serialized, /prompt|result|"text"|providerPayload/i);
});

test('closeOperation releases reserved child to unsent, returns pending to unallocated, closes once without touching admittedAttempts or stopped', async () => {
  const store = recoveryReservedStore();
  const reservedAccountBefore = store.account.reservedMicrousd as bigint;
  const runAdmittedBefore = store.run.admittedAttempts as number;
  const opAdmittedBefore = store.operation.admittedAttempts as number;
  const pendingOpBefore = store.operation.pendingMicrousd as bigint;
  const unallocOpBefore = store.operation.unallocatedMicrousd as bigint;
  const port = createRecoveryPort(
    custodyStore(createRecoveryTx(store), runtimeWithTerminal()),
  );
  const closed = await port.closeOperation(buildCloseRequest());
  assert.equal(closed.kind, 'ok');
  if (closed.kind !== 'ok') return;
  assert.equal(store.attempt.state, 'unsent');
  assert.equal(store.attempt.actualMicrousd, 0n);
  assert.equal(store.attempt.outcome, 'refused-unsent');
  assert.equal(store.operation.state, 'closed');
  assert.ok(store.operation.closeReceipt);
  assert.ok(store.operation.closeHash);
  assert.equal(
    store.operation.closeHash,
    sha256CanonicalJson(store.operation.closeReceipt),
  );
  assert.equal(store.operation.pendingMicrousd, 0n);
  assert.equal(store.operation.unallocatedMicrousd, 0n);
  assert.ok(pendingOpBefore > 0n);
  assert.ok(unallocOpBefore > 0n);
  assert.equal(
    store.account.reservedMicrousd,
    reservedAccountBefore - BigInt(closed.value.released.microusd),
  );
  assert.equal(store.run.admittedAttempts, runAdmittedBefore);
  assert.equal(store.operation.admittedAttempts, opAdmittedBefore);
  assert.equal(store.account.stopped, true);
  assert.equal(store.lane.stopped, true);
});

test('duplicate close returns stored receipt without a second release', async () => {
  const store = recoveryReservedStore();
  const port = createRecoveryPort(
    custodyStore(createRecoveryTx(store), runtimeWithTerminal()),
  );
  const first = await port.closeOperation(buildCloseRequest());
  assert.equal(first.kind, 'ok');
  const reservedAfterFirst = store.account.reservedMicrousd;
  const writesAfterFirst = store.writes;
  const second = await port.closeOperation(buildCloseRequest());
  assert.equal(second.kind, 'ok');
  if (first.kind === 'ok' && second.kind === 'ok') {
    assert.deepEqual(second.value, first.value);
    assert.equal(second.value.requestHash, first.value.requestHash);
  }
  assert.equal(store.account.reservedMicrousd, reservedAfterFirst);
  assert.equal(store.writes, writesAfterFirst);
});

test('wrong run, wrong revision, and unelapsed deadline refuse with no writes', async () => {
  const store = recoveryReservedStore();
  const port = createRecoveryPort(
    custodyStore(createRecoveryTx(store), runtimeWithTerminal()),
  );
  const baselineWrites = store.writes;

  const wrongRun = await port.closeOperation(
    buildCloseRequest({ runId: '00000000-0000-4000-8000-000000009999' }),
  );
  assert.equal(wrongRun.kind, 'refused');
  if (wrongRun.kind === 'refused') {
    assert.equal(wrongRun.code, 'invalid-binding');
  }

  const wrongRevision = await port.closeOperation(
    buildCloseRequest({ expectedRevision: 99 }),
  );
  assert.equal(wrongRevision.kind, 'refused');
  if (wrongRevision.kind === 'refused') {
    assert.equal(wrongRevision.code, 'conflict');
  }

  const operatorPort = createRecoveryPort(
    custodyStore(createRecoveryTx(store), operatorAuthority(null)),
  );
  const notElapsed = await operatorPort.closeAbandonedOperation(
    buildCloseRequest({ reason: 'deadline' }),
  );
  assert.equal(notElapsed.kind, 'refused');
  if (notElapsed.kind === 'refused') {
    assert.equal(notElapsed.code, 'deadline');
  }

  assert.equal(store.writes, baselineWrites);
  assert.equal(store.operation.state, 'open');
});

test('operator close accepts exact terminal or elapsed deadline; mismatched terminal does not fall through to deadline', async () => {
  const terminalStore = recoveryReservedStore();
  const terminalPort = createRecoveryPort(
    custodyStore(
      createRecoveryTx(terminalStore),
      operatorAuthority(terminalEvidence()),
    ),
  );
  const byTerminal = await terminalPort.closeAbandonedOperation(
    buildCloseRequest({ reason: 'terminal' }),
  );
  assert.equal(byTerminal.kind, 'ok');
  if (byTerminal.kind === 'ok') {
    assert.equal(byTerminal.value.reason, 'terminal');
    assert.equal(byTerminal.value.actorRole, 'operator');
  }

  const deadlineStore = recoveryReservedStore();
  deadlineStore.operation = {
    ...deadlineStore.operation,
    deadline: new Date(DB_NOW_MS - 60_000),
  };
  const deadlinePort = createRecoveryPort(
    custodyStore(createRecoveryTx(deadlineStore), operatorAuthority(null)),
  );
  const byDeadline = await deadlinePort.closeAbandonedOperation(
    buildCloseRequest({ reason: 'deadline' }),
  );
  assert.equal(byDeadline.kind, 'ok');
  if (byDeadline.kind === 'ok') {
    assert.equal(byDeadline.value.reason, 'deadline');
    assert.equal(byDeadline.value.evidenceDigest, null);
  }

  const mismatchStore = recoveryReservedStore();
  mismatchStore.operation = {
    ...mismatchStore.operation,
    deadline: new Date(DB_NOW_MS - 60_000),
  };
  const mismatchedNative = {
    ...nativeRunBinding(),
    runNativeId: 'other-run-native-id',
  };
  const mismatchPort = createRecoveryPort(
    custodyStore(
      createRecoveryTx(mismatchStore),
      operatorAuthority(terminalEvidence(mismatchedNative)),
    ),
  );
  const writesBefore = mismatchStore.writes;
  const refused = await mismatchPort.closeAbandonedOperation(
    buildCloseRequest({ reason: 'deadline' }),
  );
  assert.equal(refused.kind, 'refused');
  if (refused.kind === 'refused') {
    assert.equal(refused.code, 'not-terminal');
  }
  assert.equal(mismatchStore.writes, writesBefore);
  assert.equal(mismatchStore.operation.state, 'open');
});

test('dispatched or uncertain attempt refuses release', async () => {
  const dispatchedStore = settlementStore();
  const dispatchedPort = createRecoveryPort(
    custodyStore(
      createRecoveryTx(dispatchedStore),
      runtimeWithTerminal(),
    ),
  );
  const writesBefore = dispatchedStore.writes;
  const dispatchedClose = await dispatchedPort.closeOperation(buildCloseRequest());
  assert.equal(dispatchedClose.kind, 'refused');
  if (dispatchedClose.kind === 'refused') {
    assert.equal(dispatchedClose.code, 'unresolved-liability');
  }
  assert.equal(dispatchedStore.writes, writesBefore);

  const uncertainStore = operatorClaimedStore();
  const uncertainPort = createRecoveryPort(
    custodyStore(
      createRecoveryTx(uncertainStore),
      operatorAuthority(null),
    ),
  );
  uncertainStore.operation = {
    ...uncertainStore.operation,
    deadline: new Date(DB_NOW_MS - 60_000),
  };
  const uncertainWrites = uncertainStore.writes;
  const uncertainClose = await uncertainPort.closeAbandonedOperation(
    buildCloseRequest({ reason: 'deadline' }),
  );
  assert.equal(uncertainClose.kind, 'refused');
  if (uncertainClose.kind === 'refused') {
    assert.equal(uncertainClose.code, 'unresolved-liability');
  }
  assert.equal(uncertainStore.writes, uncertainWrites);
});

test('createUsageCustody exposes eight runtime methods and throws unless role is runtime', () => {
  const database = { transaction: async () => ({}) } as never;
  assert.throws(
    () => createUsageCustody(database, { ...trustedAuthority(), role: 'operator' }),
    /runtime factory requires runtime role/,
  );
  const custody = createUsageCustody(database, trustedAuthority());
  assert.deepEqual(Object.keys(custody).sort(), [...RUNTIME_METHODS].sort());
  assert.equal('reconcileClaimedAttempt' in custody, false);
  assert.equal('closeAbandonedOperation' in custody, false);
});

test('reconcileClaimedAttempt returns unresolved-liability without settlement effects unless lookup matches known-invalid', async () => {
  const operator = operatorAuthority();
  const makePort = (store: ReturnType<typeof settlementStore>) =>
    createRecoveryPort(custodyStore(createSettlementTx(store), operator));

  const noClaimStore = settlementStore();
  let lookupCalled = false;
  const noClaim = await makePort(noClaimStore).reconcileClaimedAttempt(
    OPERATION_ID,
    ATTEMPT_ID,
    async () => {
      lookupCalled = true;
      return knownInvalidObservation();
    },
  );
  assert.equal(noClaim.kind, 'refused');
  if (noClaim.kind === 'refused') {
    assert.equal(noClaim.code, 'unresolved-liability');
  }
  assert.equal(lookupCalled, false);
  assert.equal(noClaimStore.attempt.state, 'dispatched');
  assert.equal(noClaimStore.attempt.result, null);

  const throwStore = operatorClaimedStore();
  const throwWrites = throwStore.writes;
  const throwResult = await makePort(throwStore).reconcileClaimedAttempt(
    OPERATION_ID,
    ATTEMPT_ID,
    async () => {
      throw new Error('lookup_failed');
    },
  );
  assert.equal(throwResult.kind, 'refused');
  if (throwResult.kind === 'refused') {
    assert.equal(throwResult.code, 'unresolved-liability');
  }
  assert.equal(throwStore.writes, throwWrites);
  assert.equal(throwStore.attempt.state, 'uncertain');
  assert.equal(throwStore.attempt.result, null);

  const unknownStore = operatorClaimedStore();
  const unknownWrites = unknownStore.writes;
  const unknownObservation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: null,
    partial: emptyPartialFields(),
    code: 'not-found',
  };
  const unknownResult = await makePort(unknownStore).reconcileClaimedAttempt(
    OPERATION_ID,
    ATTEMPT_ID,
    async () => unknownObservation,
  );
  assert.equal(unknownResult.kind, 'refused');
  if (unknownResult.kind === 'refused') {
    assert.equal(unknownResult.code, 'unresolved-liability');
  }
  assert.equal(unknownStore.writes, unknownWrites);
  assert.equal(unknownStore.claims.length, 1);

  const mismatchStore = operatorClaimedStore();
  const mismatchWrites = mismatchStore.writes;
  const mismatchResult = await makePort(mismatchStore).reconcileClaimedAttempt(
    OPERATION_ID,
    ATTEMPT_ID,
    async () =>
      knownInvalidObservation({ externalGenerationId: 'other-generation-id' }),
  );
  assert.equal(mismatchResult.kind, 'refused');
  if (mismatchResult.kind === 'refused') {
    assert.equal(mismatchResult.code, 'unresolved-liability');
  }
  assert.equal(mismatchStore.writes, mismatchWrites);
  assert.equal(mismatchStore.attempt.result, null);

  const matchStore = operatorClaimedStore();
  const matchWritesBefore = matchStore.writes;
  const matchResult = await makePort(matchStore).reconcileClaimedAttempt(
    OPERATION_ID,
    ATTEMPT_ID,
    async () => knownInvalidObservation(),
  );
  assert.equal(matchResult.kind, 'ok');
  if (matchResult.kind === 'ok') {
    assert.equal(matchResult.value.outcome, 'failed-known-usage');
  }
  assert.ok(matchStore.writes > matchWritesBefore);
  assert.equal(matchStore.attempt.state, 'settled');
  assert.equal(matchStore.attempt.result, null);
  assert.equal(matchStore.claims.length, 1);
});

test('closeOperation without terminal evidence refuses before writes', async () => {
  const store = recoveryReservedStore();
  const port = createRecoveryPort(
    custodyStore(createRecoveryTx(store), runtimeWithTerminal(null)),
  );
  const writesBefore = store.writes;
  const refused = await port.closeOperation(buildCloseRequest());
  assert.equal(refused.kind, 'refused');
  if (refused.kind === 'refused') {
    assert.equal(refused.code, 'not-terminal');
  }
  assert.equal(store.writes, writesBefore);
});

const OR_GEN = 'gen-if-e1-15-recovery-01';
const OR_MODEL = 'openai/gpt-4o-mini';
const OR_ISSUER = 'openrouter:production';

function openAiOperator(): TrustedAuthority {
  return { ...operatorAuthority(), route: openAiRouteAuthority() };
}

function orPartial(overrides: Record<string, unknown> = {}) {
  return {
    ...emptyPartialFields(),
    issuer: OR_ISSUER,
    externalGenerationId: OR_GEN,
    reportedModel: OR_MODEL,
    reportedProvider: 'OpenAI',
    ...overrides,
  };
}

function orClaimedStore(
  options: {
    attemptPartial?: unknown;
    provenance?: unknown;
    claimIssuer?: string;
    attemptState?: string;
    dispatchHash?: string;
  } = {},
) {
  const store = operatorClaimedStore();
  store.attempt = {
    ...store.attempt,
    state: options.attemptState ?? 'uncertain',
    partialEvidence:
      'attemptPartial' in options ? options.attemptPartial : orPartial(),
    ...(options.dispatchHash === undefined
      ? {}
      : { dispatchHash: options.dispatchHash }),
  };
  store.claims = [
    {
      issuerNamespace: options.claimIssuer ?? OR_ISSUER,
      externalGenerationId: Buffer.from(OR_GEN, 'utf8'),
      legacyAttemptId: null,
      attemptId: ATTEMPT_ID,
      correlationHash: 'e'.repeat(64),
      provenance: options.provenance ?? null,
    },
  ];
  return store;
}

function lookupBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: OR_GEN,
    model: OR_MODEL,
    provider: 'OpenAI',
    native_tokens_prompt: 100,
    native_tokens_completion: 50,
    total_tokens: 150,
    total_cost: 0.001,
    ...overrides,
  });
}

test('reconcileClaimedAttempt composes with createStoredClaimLookup using recovery-produced input (openai -> OpenAI)', async () => {
  const store = orClaimedStore({
    attemptPartial: null,
    provenance: {
      schemaVersion: 1,
      transport: 'completion',
      wireHash: 'b'.repeat(64),
      attemptId: ATTEMPT_ID,
      observationDigest: 'd'.repeat(64),
      partial: orPartial({ inputTokens: 100 }),
    },
  });
  const seen: ClaimedLookupRequest[] = [];
  const urls: string[] = [];
  const stored = createStoredClaimLookup(
    async (request: { url: string }) => {
      urls.push(request.url);
      return { status: 200, text: lookupBody() };
    },
  );
  const result = await createRecoveryPort(
    custodyStore(createSettlementTx(store), openAiOperator()),
  ).reconcileClaimedAttempt(OPERATION_ID, ATTEMPT_ID, async (input) => {
    seen.push(input);
    return stored(input);
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.expectedProvider, 'OpenAI');
  assert.equal(seen[0]?.expectedModel, OR_MODEL);
  assert.equal(seen[0]?.issuer, OR_ISSUER);
  assert.equal(seen[0]?.partial.inputTokens, 100);
  assert.equal(urls.length, 1);
  assert.equal(result.kind, 'ok');
  if (result.kind === 'ok') {
    assert.equal(result.value.outcome, 'failed-known-usage');
  }
  assert.equal(store.attempt.state, 'settled');
});

test('reconcileClaimedAttempt never invokes lookup for ineligible or contradictory evidence', async () => {
  const goodProvenance = {
    schemaVersion: 1,
    transport: 'completion',
    wireHash: 'b'.repeat(64),
    attemptId: ATTEMPT_ID,
    observationDigest: 'd'.repeat(64),
    partial: orPartial({ inputTokens: 100 }),
  };
  const cases: ReadonlyArray<
    Readonly<{ name: string; options: Parameters<typeof orClaimedStore>[0] }>
  > = [
    { name: 'terminal attempt', options: { attemptState: 'settled' } },
    { name: 'wrong issuer', options: { claimIssuer: 'other:issuer' } },
    {
      name: 'wrong generation in stored partial',
      options: { attemptPartial: orPartial({ externalGenerationId: 'gen-other' }) },
    },
    {
      name: 'wrong stored model',
      options: { attemptPartial: orPartial({ reportedModel: 'other/model' }) },
    },
    {
      name: 'wrong stored provider',
      options: { attemptPartial: orPartial({ reportedProvider: 'openai' }) },
    },
    {
      name: 'claim and attempt partials contradict',
      options: {
        provenance: goodProvenance,
        attemptPartial: orPartial({ inputTokens: 101 }),
      },
    },
    {
      name: 'malformed attempt partial is not replaced by empty facts',
      options: { attemptPartial: { issuer: OR_ISSUER } },
    },
    {
      name: 'malformed claim provenance is not replaced by empty facts',
      options: { provenance: { schemaVersion: 1, partial: { bogus: true } } },
    },
    {
      name: 'unknown provenance schema',
      options: { provenance: { ...goodProvenance, schemaVersion: 2 } },
    },
    {
      name: 'altered original dispatch commitment',
      options: { dispatchHash: 'f'.repeat(64) },
    },
  ];
  for (const entry of cases) {
    const store = orClaimedStore(entry.options);
    const writes = store.writes;
    let lookups = 0;
    const result = await createRecoveryPort(
      custodyStore(createSettlementTx(store), openAiOperator()),
    ).reconcileClaimedAttempt(OPERATION_ID, ATTEMPT_ID, async () => {
      lookups += 1;
      throw new Error('lookup must not run');
    });
    assert.equal(lookups, 0, entry.name);
    assert.equal(result.kind, 'refused', entry.name);
    assert.equal(store.writes, writes, entry.name);
  }

  // Absent evidence is eligible and distinct from malformed evidence.
  const absent = orClaimedStore({ attemptPartial: null });
  let absentLookups = 0;
  await createRecoveryPort(
    custodyStore(createSettlementTx(absent), openAiOperator()),
  ).reconcileClaimedAttempt(OPERATION_ID, ATTEMPT_ID, async (input) => {
    absentLookups += 1;
    assert.equal(input.partial.inputTokens, null);
    throw new Error('stop');
  });
  assert.equal(absentLookups, 1);
});
