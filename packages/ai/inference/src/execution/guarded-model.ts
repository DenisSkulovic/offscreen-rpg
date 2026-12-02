import { createHash } from 'node:crypto';

import type {
  EmbeddingModelV4,
  ImageModelV4,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  ProviderV4,
} from '@ai-sdk/provider';
import { Context } from '@temporalio/activity';

import {
  createMonotonicRemainingClock,
  earliestWallDeadlineMs,
  hasPostCommitDispatchBudget,
  hasPreCasDispatchBudget,
  postCommitTransportTimeoutMs,
  readActivityBinding,
  validateDbTimeAgainstWallInterval,
  type NativeActivityBinding,
  type ReadActivityBindingOptions,
  type TrustedNativeBindingConfig,
} from '../temporal/activity-binding.js';
import {
  computeObservationDigest,
  guardResolvedInvocationFacts,
  guardStoredResultFromFinishAttempt,
  guardStoredResultFromReserveAttempt,
  type DeliveredStoredResult,
  type RuntimeCustody,
} from './guard-contract.js';
import type { KnownUsage, ProviderObservation, StoredResult } from '../providers/openrouter/normalize.js';
import { createTransport } from '../providers/openrouter/transport.js';
import { inferenceRoute, inferenceRouteHash } from '../routing/route.js';
import { E1_PINNED_SOURCE_DIGEST, prepareWire, type RecipeId, type WirePhase } from '../requests/wire.js';
import {
  mapStoredResultToV4,
  storedResultDeliverable,
} from './model-result.js';

const GUARDED_MODEL_ID = inferenceRoute.model;
const GUARDED_PROVIDER_ID = 'offscreen-inference-e1';

const EMPTY_PARTIAL = {
  issuer: null,
  externalGenerationId: null,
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
} as const;

export type GuardObservationPhase =
  | 'started'
  | 'settled'
  | 'refused'
  | 'uncertain';

export type GuardObservation = Readonly<{
  phase: GuardObservationPhase;
  routeId: string;
  code: string | null;
  operationId: string | null;
  attemptId: string | null;
  durationMs: number;
  usage: KnownUsage | null;
}>;

export type GuardedClock = Readonly<{
  wallMs: () => number;
  monotonicMs: () => number;
}>;

export type GuardedProviderConfig = Readonly<{
  custody: RuntimeCustody;
  trustedNative: TrustedNativeBindingConfig;
  credential: string;
  fetchFn: typeof fetch;
  clock: GuardedClock;
  readContext?: () => Context;
  observe?: (event: GuardObservation) => void;
}>;

type WireBinding = Readonly<{
  wireHash: string;
  wireBytes: number;
  phase: WirePhase;
  routeHash: string;
}>;

type NativeAttemptBinding = Readonly<{
  namespaceId: string;
  namespaceName: string;
  workflowId: string;
  runNativeId: string;
  workflowType: string;
  taskQueue: string;
  activityId: string;
  nativeAttempt: number;
  activityType: string;
  isLocal: boolean;
  inWorkflow: boolean;
}>;

function refusal(code: string): Error {
  const error = new Error(code);
  error.name = 'GuardModelRefusal';
  return error;
}

function freezeConfig<T extends object>(value: T): T {
  return Object.freeze(value);
}

function toNativeAttemptBinding(
  binding: NativeActivityBinding,
): NativeAttemptBinding {
  return {
    namespaceId: binding.namespaceId,
    namespaceName: binding.namespaceName,
    workflowId: binding.workflowId,
    runNativeId: binding.runNativeId,
    workflowType: binding.workflowType,
    taskQueue: binding.taskQueue,
    activityId: binding.activityId,
    nativeAttempt: binding.nativeAttempt,
    activityType: binding.activityType,
    isLocal: binding.isLocal,
    inWorkflow: binding.inWorkflow,
  };
}

function sha256Utf8(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function wireFromPrepared(
  body: string,
  byteLength: number,
  phase: WirePhase,
): WireBinding {
  return {
    wireHash: sha256Utf8(body),
    wireBytes: byteLength,
    phase,
    routeHash: inferenceRouteHash,
  };
}

function emptyUnknownObservation(
  externalGenerationId: string | null,
): ProviderObservation {
  return {
    kind: 'unknown',
    issuer: 'openrouter:production',
    externalGenerationId,
    partial: { ...EMPTY_PARTIAL },
    code: 'provider-unknown',
  };
}

function toNormalizeStored(result: DeliveredStoredResult): StoredResult {
  return result as unknown as StoredResult;
}

function asRecipeId(value: string): RecipeId | null {
  if (value === 'direct.v1' || value === 'read-then-result.v1') {
    return value;
  }
  return null;
}

export function createGuardedProvider(
  rawConfig: GuardedProviderConfig,
): ProviderV4 {
  const config = freezeConfig({
    ...rawConfig,
    trustedNative: { ...rawConfig.trustedNative },
    clock: { ...rawConfig.clock },
  });

  const postCompletion = createTransport(config.fetchFn, config.credential);
  let active = false;

  const emit = (
    phase: GuardObservationPhase,
    startedMono: number,
    fields: Omit<GuardObservation, 'phase' | 'routeId' | 'durationMs'>,
  ): void => {
    if (config.observe === undefined) return;
    try {
      config.observe({
        phase,
        routeId: inferenceRoute.routeId,
        durationMs: Math.max(0, Math.round(config.clock.monotonicMs() - startedMono)),
        ...fields,
      });
    } catch {
      // Observer failures do not change outcomes.
    }
  };

  const readContext = config.readContext ?? (() => Context.current());

  const createLanguageModel = (): LanguageModelV4 => ({
    specificationVersion: 'v4',
    provider: GUARDED_PROVIDER_ID,
    modelId: GUARDED_MODEL_ID,
    supportedUrls: {},
    async doGenerate(
      options: LanguageModelV4CallOptions,
    ): Promise<LanguageModelV4GenerateResult> {
      if (active) {
        throw refusal('concurrent-refused');
      }
      active = true;
      const startedMono = config.clock.monotonicMs();
      let binding: NativeActivityBinding | null = null;
      let operationId: string | null = null;
      let attemptId: string | null = null;

      const reject = (
        code: string,
        phase: 'refused' | 'uncertain' = 'refused',
      ): never => {
        emit(phase, startedMono, {
          code,
          operationId,
          attemptId,
          usage: null,
        });
        throw refusal(code);
      };

      const bindingOptions: ReadActivityBindingOptions | undefined =
        options.abortSignal !== undefined
          ? { signal: options.abortSignal }
          : undefined;

      emit('started', startedMono, {
        code: null,
        operationId,
        attemptId,
        usage: null,
      });

      try {
        // 1. Resolve the authorized invocation.
        let activityContext: Context;
        try {
          activityContext = readContext();
        } catch {
          return reject('unbound');
        }

        const bindingResult = readActivityBinding(
          config.trustedNative,
          activityContext,
          bindingOptions,
        );
        if (bindingResult.kind !== 'ok') {
          return reject(bindingResult.code);
        }
        binding = bindingResult.value;

        const native = toNativeAttemptBinding(binding);
        const wallBefore = config.clock.wallMs();
        const resolved = await config.custody.resolveInvocation(native);
        const wallAfter = config.clock.wallMs();

        const invocationResult = guardResolvedInvocationFacts(resolved);
        if (invocationResult.kind !== 'ok') {
          return reject(invocationResult.code);
        }
        const invocation = invocationResult.value;
        operationId = invocation.operationId;

        if (invocation.sourceDigest !== E1_PINNED_SOURCE_DIGEST) {
          return reject('source-digest-mismatch');
        }

        const skew = validateDbTimeAgainstWallInterval(
          invocation.dbNowMs,
          wallBefore,
          wallAfter,
        );
        if (skew !== null) {
          return reject(skew);
        }

        const recipeId = asRecipeId(invocation.recipeId);
        if (recipeId === null) {
          return reject('recipe-unknown');
        }

        // 2. Validate deadline and prepare exact request.
        const earliestDeadline = earliestWallDeadlineMs(
          binding,
          invocation.deadlineMs,
        );
        if (earliestDeadline === null) {
          return reject('deadline');
        }

        const monoClock = createMonotonicRemainingClock(
          earliestDeadline,
          config.clock.wallMs(),
        );
        if (monoClock === null) {
          return reject('deadline');
        }

        if (!hasPreCasDispatchBudget(monoClock.remainingMs())) {
          return reject('deadline');
        }

        const prepared = prepareWire({
          options,
          phase: invocation.phase,
          recipe: recipeId,
          sourceDigest: invocation.sourceDigest,
          priorToolCall: invocation.priorToolCall,
          byteLimit: invocation.byteLimit,
        });
        if (prepared.kind === 'refused') {
          return reject(prepared.code);
        }

        const wire = wireFromPrepared(
          prepared.body,
          prepared.byteLength,
          invocation.phase,
        );
        if (
          wire.wireHash !== prepared.sha256 ||
          wire.wireBytes !== prepared.byteLength
        ) {
          return reject('invalid-state');
        }

        // 3. Reserve expenditure or return an already settled result.
        const reserveResult = await config.custody.reserveAttempt(
          native,
          wire,
          invocation.revision,
        );

        const terminalReplay = guardStoredResultFromReserveAttempt(reserveResult);
        if (terminalReplay.kind === 'ok') {
          const stored = toNormalizeStored(terminalReplay.value);
          if (!storedResultDeliverable(stored, invocation.phase)) {
            return reject('provider-invalid');
          }
          const mapped = mapStoredResultToV4(stored);
          emit('settled', startedMono, {
            code: null,
            operationId,
            attemptId,
            usage: stored.usage,
          });
          return mapped;
        }
        if (
          reserveResult.kind === 'ok' &&
          reserveResult.value.kind === 'terminal' &&
          reserveResult.value.outcome !== 'delivered'
        ) {
          const terminalCode = reserveResult.value.code;
          return reject(terminalCode);
        }
        if (reserveResult.kind !== 'ok') {
          return reject(reserveResult.code);
        }

        const reserved = reserveResult.value;
        if (reserved.kind !== 'reserved') {
          return reject('invalid-state');
        }

        attemptId = reserved.reservation.attemptId;
        operationId = reserved.reservation.operationId;

        // 4. Authorize dispatch and consume one-use permit.
        const dispatchBudget = {
          activityDeadlineMs: earliestDeadline,
          monotonicRemainingMs: monoClock.remainingMs(),
          signal: binding.cancellation.signal,
        };

        const authorizeResult = await config.custody.authorizeDispatch(
          reserved.liveHandle,
          dispatchBudget,
        );

        if (authorizeResult.kind === 'unknown') {
          return reject(authorizeResult.code, 'uncertain');
        }
        if (authorizeResult.kind !== 'ok') {
          return reject(authorizeResult.code);
        }

        const permit = authorizeResult.value;
        const consumeWire = wireFromPrepared(
          prepared.body,
          prepared.byteLength,
          invocation.phase,
        );
        if (
          consumeWire.wireHash !== prepared.sha256 ||
          consumeWire.wireBytes !== prepared.byteLength
        ) {
          return reject('receipt-conflict');
        }

        const consumeResult = config.custody.consumePermit(permit, consumeWire);
        if (consumeResult.kind !== 'ok') {
          return reject(consumeResult.code, 'uncertain');
        }
        const dispatchReceipt = consumeResult.value;

        // 5. Execute provider request when permitted.
        const postClock = createMonotonicRemainingClock(
          earliestDeadline,
          config.clock.wallMs(),
        );
        const remainingAfterCommit = postClock?.remainingMs() ?? 0;
        const cancelledAfterCommit = binding.cancellation.signal.aborted;
        const transportBudget = postCommitTransportTimeoutMs(remainingAfterCommit);
        const postCommitOk =
          !cancelledAfterCommit &&
          hasPostCommitDispatchBudget(remainingAfterCommit) &&
          transportBudget !== null;

        let observation: ProviderObservation;
        let trustworthyGenerationId: string | null = null;

        if (!postCommitOk) {
          observation = emptyUnknownObservation(trustworthyGenerationId);
        } else {
          try {
            const transportResult = await postCompletion({
              body: prepared.body,
              expectedPhase: invocation.phase,
              recipe: recipeId,
              timeoutMs: transportBudget,
              signal: binding.cancellation.signal,
            });
            observation = transportResult.observation;
            if (observation.kind === 'known-valid' || observation.kind === 'known-invalid') {
              trustworthyGenerationId = observation.facts.externalGenerationId;
            } else if (observation.externalGenerationId !== null) {
              trustworthyGenerationId = observation.externalGenerationId;
            }
          } catch {
            observation = emptyUnknownObservation(trustworthyGenerationId);
          }
        }

        // 6. Settle provider outcome and return validated content.
        const evidence = {
          transport: 'completion' as const,
          wireHash: consumeWire.wireHash,
          attemptId: dispatchReceipt.attemptId,
          observationDigest: computeObservationDigest({
            observation,
            attemptId: dispatchReceipt.attemptId,
            wireHash: consumeWire.wireHash,
            transport: 'completion',
          }),
        };

        const finishResult = await config.custody.finishAttempt(
          dispatchReceipt,
          observation as Parameters<RuntimeCustody['finishAttempt']>[1],
          evidence,
        );

        const delivered = guardStoredResultFromFinishAttempt(finishResult);
        if (delivered.kind !== 'ok') {
          const phase =
            finishResult.kind === 'ok' &&
            finishResult.value.outcome === 'uncertain'
              ? 'uncertain'
              : 'refused';
          emit(phase, startedMono, {
            code: delivered.code,
            operationId,
            attemptId,
            usage: null,
          });
          throw refusal(delivered.code);
        }

        const storedDelivered = toNormalizeStored(delivered.value);
        if (!storedResultDeliverable(storedDelivered, invocation.phase)) {
          return reject('provider-invalid');
        }

        const mapped = mapStoredResultToV4(storedDelivered);
        emit('settled', startedMono, {
          code: null,
          operationId,
          attemptId,
          usage: storedDelivered.usage,
        });

        if (binding.cancellation.signal.aborted) {
          throw refusal('cancelled');
        }

        return mapped;
      } finally {
        binding?.cancellation.close();
        active = false;
      }
    },
    async doStream(): Promise<never> {
      throw refusal('streaming-refused');
    },
  });

  return {
    specificationVersion: 'v4',
    languageModel(modelId: string): LanguageModelV4 {
      if (modelId !== GUARDED_MODEL_ID) {
        throw refusal('unknown-model');
      }
      return createLanguageModel();
    },
    embeddingModel(): EmbeddingModelV4 {
      throw refusal('embedding-refused');
    },
    imageModel(): ImageModelV4 {
      throw refusal('image-refused');
    },
  };
}