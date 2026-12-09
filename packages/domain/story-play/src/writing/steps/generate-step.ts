// One generation step (DUR §7.1): input capture, wire check, T1, T2, one send, result, B. The
// Models lane (`stepOperation`) owns the send, its timeout, abort and result classification;
// its ports here are the Story Play custody operations.
import type { AgentBindings } from '@offscreen/agents/composition';
import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import {
  createLiveExchangeReceipt,
  createPreviewHandoff,
  stepOperation,
  type LaneNativeRequest,
  type LaneNativeResult,
  type LiveExchangeReceiptBuilder,
  type OpenRouterGenerationLookupInput,
  type OpenRouterGenerationReceipt,
  type StepInvoker,
  type StepOperationPorts,
  usdDecimalLexemesEqual,
} from '@offscreen/models/execution';
import {
  consumePermit,
  type AttemptBinding,
  type DispatchPermit,
  type RunRef,
} from '@offscreen/usage/composition';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import type { StoryPlayAuthorityDeps } from '../usage.js';
import type { PreviewPublisher } from '../preview.js';
import { WRITER_PURPOSES } from '../policy.js';
import type { WriterPurposePolicy } from '../route-policy.js';
import { authorizeStep } from './authorize.js';
import { captureBodies } from './capture.js';
import { releaseUnsentStep } from './release.js';
import type { FenceIdentity } from '../attempts/fence.js';
import { lockStepAttempt, prepareStableWire, reserveStep } from './reserve.js';
import {
  liveExchangeBindingOf,
  registerObservationOnReceipt,
  settlementObservationKind,
  type StepEvidence,
} from './binding.js';
import {
  recordEffectId,
  settleStep,
  storeResult,
  type SettleStepDeps,
  type SettleStepInput,
} from './settle.js';
import { WRITER_EXECUTION } from '../run.js';
import {
  createStepFacts,
  markDispatchConflict,
  markDispatchSent,
  markUnacknowledged,
  tokenCount,
  type StepFacts,
} from './step-facts.js';

/** The configured writer route for the attempt's admission purpose. */
async function purposePolicyForStep(
  db: Db,
  deps: Pick<StoryPlayAuthorityDeps, 'policy'>,
  identity: Pick<FenceIdentity, 'storyId' | 'attemptId' | 'executorRef'>,
): Promise<WriterPurposePolicy> {
  return db.transaction(async (tx) => {
    const attempt = await lockStepAttempt(tx, identity);
    const purpose = WRITER_PURPOSES.find((p) => p === attempt.purpose);
    if (!purpose) {
      throw new Error('story play attempt has no funded operation');
    }
    return deps.policy[purpose];
  });
}

export const STEP_CUSTODY = {
  captureBodies,
  purposePolicyForStep,
  prepareStableWire,
  reserveStep,
  authorizeStep,
  releaseUnsentStep,
  storeResult,
  settleStep,
  recordEffectId,
  consumePermit,
};
export type StepCustody = typeof STEP_CUSTODY;

/** Beyond these waiting for the broker the preview turns off; generation is unaffected. */
const PREVIEW_QUEUE = {
  maxChunks: 1024,
  maxBytes: 256 * 1024,
  drainMs: 1_000,
} as const;

export interface GenerateStepContext extends StoryPlayAuthorityDeps {
  readonly db: Db;
  readonly invoker: StepInvoker;
  readonly custody?: Partial<StepCustody> | undefined;
  /** Absent, no preview text leaves the model stream. */
  readonly preview?: PreviewPublisher | undefined;
  /**
   * Worker-wired OpenRouter metadata lookup for live lanes only. Story Play never holds
   * supplier credentials.
   */
  readonly generationLookup?: (
    input: OpenRouterGenerationLookupInput,
  ) => Promise<OpenRouterGenerationReceipt>;
}

export interface GenerateStepInput {
  readonly storyId: string;
  readonly attemptId: string;
  readonly userId: string;
  readonly executorRef: string;
  readonly run: RunRef;
  readonly operationId: string;
  readonly request: StepRequest;
  readonly try: number;
  readonly tools: Pick<AgentBindings, 'toolsFor'>;
  readonly signal: AbortSignal;
}

/**
 * A custody write was not acknowledged: the caller reads the step row and never resends on
 * the strength of this call.
 */
export class StepUnacknowledged extends Error {
  constructor() {
    super('step custody unacknowledged');
    this.name = 'StepUnacknowledged';
  }
}

type Messages = StepRequest['messages'][number];
type Tools = ReturnType<AgentBindings['toolsFor']>;
type Native = LaneNativeResult<Messages, unknown>;
type NativeOk = Extract<Native, { kind: 'ok' }>;

/** The observation the lane accepted, from the same native fields it classified. */
function accepted(native: NativeOk): StepObservation {
  const { responseMessages } = native;
  return native.finishReason === 'tool-calls'
    ? {
        kind: 'proposals',
        calls: native.toolCalls.map(({ toolCallId, toolName, input }) => ({
          toolCallId,
          toolName,
          input: input as never,
        })),
        responseMessages,
      }
    : {
        kind: 'answer',
        text: native.content
          .filter((part) => part.type === 'text')
          .map((part) => part.text ?? '')
          .join(''),
        responseMessages,
      };
}

/**
 * The provider's token counts under the quote's native units. An unreported count is left
 * out, so Usage keeps its `missing_metering` hold.
 */
function metadataMeasurements(
  receipt: Extract<OpenRouterGenerationReceipt, { kind: 'ok' }>,
): StepEvidence['measurements'] {
  const items: StepEvidence['measurements'] = [];
  if (receipt.tokens.prompt !== undefined) {
    items.push({
      state: 'known',
      name: 'input_tokens',
      value: String(receipt.tokens.prompt),
    });
  }
  if (receipt.tokens.completion !== undefined) {
    items.push({
      state: 'known',
      name: 'output_tokens',
      value: String(receipt.tokens.completion),
    });
  }
  return items;
}

function streamContradictsMetadata(
  native: Native | undefined,
  metadata: Extract<OpenRouterGenerationReceipt, { kind: 'ok' }>,
  streamAmountLexeme: string | null,
): boolean {
  if (
    native?.tokens?.input !== undefined &&
    metadata.tokens.prompt !== undefined &&
    native.tokens.input !== metadata.tokens.prompt
  ) {
    return true;
  }
  if (
    native?.tokens?.output !== undefined &&
    metadata.tokens.completion !== undefined &&
    native.tokens.output !== metadata.tokens.completion
  ) {
    return true;
  }
  if (
    streamAmountLexeme !== null &&
    !usdDecimalLexemesEqual(streamAmountLexeme, metadata.totalCostLexeme)
  ) {
    return true;
  }
  return false;
}

/** Sanitized generation metadata lookup trace for live exchange receipts. */
function liveGenerationLookupDiagnostic(
  generationId: string,
  request: StepRequest,
  tryNumber: number,
  lookup: OpenRouterGenerationReceipt,
  boundedReason: string,
): Readonly<Record<string, string>> {
  const trace = lookup.diagnostic;
  return {
    generationId,
    stepId: request.stepId,
    try: String(tryNumber),
    logicalAttemptId: request.logicalAttemptId,
    lookupAttempts: trace?.lookupAttempts ?? '1',
    lookupElapsedMs: trace?.lookupElapsedMs ?? '0',
    boundedReason,
  };
}

function measured(native: Native | undefined) {
  const counts = [
    ['input_tokens', native?.tokens?.input],
    ['output_tokens', native?.tokens?.output],
  ] as const;
  return counts.flatMap(([name, value]) =>
    value === undefined
      ? []
      : [{ state: 'known' as const, name, value: String(value) }],
  );
}

const USD_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/;

export async function generateStep(
  ctx: GenerateStepContext,
  input: GenerateStepInput,
  facts: StepFacts = createStepFacts(),
): Promise<StepObservation> {
  const custody: StepCustody = { ...STEP_CUSTODY, ...ctx.custody };
  const { db } = ctx;
  const { storyId, attemptId, request, signal } = input;
  // A tool terminal's final phase is an ordinary tool step that exposes only the submission.
  const finalOnly = request.finalOnly && request.exposure.length === 0;
  const tools = finalOnly ? undefined : input.tools.toolsFor(request.exposure);

  const bodies = [
    { text: request.instructions, mediaType: 'text/plain; charset=utf-8' },
    {
      text: JSON.stringify(request.messages),
      mediaType: 'application/json',
    },
    {
      text: JSON.stringify(
        Object.entries(tools ?? {}).map(([name, tool]) => ({
          name,
          description: (tool as { description?: string }).description ?? '',
          inputSchema: z.toJSONSchema(tool.inputSchema as z.ZodType),
        })),
      ),
      mediaType: 'application/json',
    },
  ];
  const identity = {
    storyId,
    attemptId,
    userId: input.userId,
    executorRef: input.executorRef,
  };
  const inputDigests = (await custody.captureBodies(db, identity, bodies)).map(
    (body) => body.digest,
  );
  const step = {
    ...identity,
    stepId: request.stepId,
    try: input.try,
  };
  const purposePolicy = await custody.purposePolicyForStep(db, ctx, identity);
  facts.modelName = purposePolicy.modelId;
  facts.transport = purposePolicy.transport;
  // One cap for the wire, the send and the quote.
  const maxOutputTokens = Math.min(
    WRITER_EXECUTION.maxStepOutputTokens,
    request.remaining.outputTokens,
    purposePolicy.maxOutputTokensPerStep,
  );
  const wireRequest: LaneNativeRequest<Messages, Tools, never> & {
    readonly maxOutputTokens: number;
  } = {
    maxOutputTokens,
    instructions: request.instructions,
    messages: request.messages,
    toolChoice: finalOnly ? 'none' : 'auto',
    ...(tools === undefined ? {} : { tools }),
    abortSignal: signal,
  };
  const checked = await custody.prepareStableWire(
    db,
    ctx.invoker,
    wireRequest as never,
    {
      ...step,
      turnId: attemptId,
      inputManifest: { inputDigests },
    },
  );
  if (checked.kind === 'unstable') {
    if (checked.recorded.status !== 'committed') {
      throw new StepUnacknowledged();
    }
    return { kind: 'failed', code: 'wire-unstable' };
  }
  const { wire } = checked;

  const deadlineAt = Math.min(
    Date.now() + WRITER_EXECUTION.stepDeadlineMs,
    request.remaining.deadlineAt,
  );

  let binding: AttemptBinding | undefined;
  let permit: DispatchPermit | undefined;
  let native: Native | undefined;
  let effectId: string | undefined;
  let effectWrite: Promise<unknown> | undefined;
  let identityConflict:
    { readonly first: string; readonly second: string } | undefined;
  let liveReceiptBuilder: LiveExchangeReceiptBuilder | undefined;
  /** Replaces the lane's answer where custody knows better. */
  let override: StepObservation | undefined;
  let unacknowledged = false;
  /** Thrown custody errors reach the lane as `unknown`; remember them. */
  const guard = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      unacknowledged = true;
      markUnacknowledged(facts);
      throw error;
    }
  };
  const observed = () => ({
    ...step,
    run: input.run,
    binding: binding!,
    observedAt: new Date().toISOString(),
  });
  const liveSettleDeps = (): SettleStepDeps => ({
    policy: purposePolicy,
    ...(liveReceiptBuilder === undefined
      ? {}
      : { liveReceipt: liveReceiptBuilder.build() }),
  });
  const ensureLiveReceiptBuilder = ():
    LiveExchangeReceiptBuilder | undefined => {
    if (purposePolicy.transport !== 'live' || binding === undefined) {
      return undefined;
    }
    liveReceiptBuilder ??= createLiveExchangeReceipt(
      liveExchangeBindingOf(binding, wire),
    );
    return liveReceiptBuilder;
  };

  const ports: StepOperationPorts<Messages, Tools, never, unknown> = {
    clock: {
      wallNow: () => Date.now(),
      monoNow: () => performance.now(),
      sleep: (ms, stop) =>
        new Promise<boolean>((resolve) => {
          if (stop.aborted) {
            resolve(false);
            return;
          }
          const onAbort = () => {
            clearTimeout(timer);
            resolve(false);
          };
          const timer = setTimeout(() => {
            stop.removeEventListener('abort', onAbort);
            resolve(true);
          }, ms);
          stop.addEventListener('abort', onAbort, { once: true });
        }),
    },
    selectTools: () => tools,
    bindStep: async () => ({
      kind: 'bound',
      lease: input.executorRef,
      logicalOrdinal: 1,
      physicalOrdinal: input.try,
      quantity: 0,
      // Money, dispatch count and authority are Usage's; these bound one send.
      policy: {
        deadlineAt,
        marginMs: 1_000,
        attemptCapMs: WRITER_EXECUTION.stepDeadlineMs,
        maxLogicalAttempts: 1,
        maxPhysicalOrdinals: WRITER_EXECUTION.maxStepTries,
        quantityCeiling: Number.MAX_SAFE_INTEGER,
        quantityPerAttempt: 1,
        cleanupMs: 10_000,
      },
    }),
    reserveAttempt: () =>
      guard(async () => {
        const result = await custody.reserveStep(db, ctx, {
          ...step,
          run: input.run,
          turnId: attemptId,
          inputDigests,
          wire,
          maxOutputTokens,
          deadline: new Date(deadlineAt).toISOString(),
        });
        if (result.status !== 'committed') {
          if (result.status === 'commitUnknown') {
            unacknowledged = true;
            markUnacknowledged(facts);
            return 'unknown';
          }
          override = {
            kind: 'refused',
            code: result.status === 'denied' ? result.reason : result.status,
          };
          return 'denied';
        }
        const reserved = result.value;
        if (reserved.kind === 'reserved') {
          binding = reserved.binding;
          return 'reserved';
        }
        if (reserved.kind === 'refused') {
          override = { kind: 'refused', code: reserved.reason };
          return 'denied';
        }
        // The try already ended: only its stored row may speak for it.
        if (reserved.reason !== 'content-erased') {
          unacknowledged = true;
        }
        override = { kind: 'failed', code: 'content-erased' };
        return 'denied';
      }),
    authorizeDispatch: () =>
      guard(async () => {
        const result = await custody.authorizeStep(db, ctx, {
          ...step,
          run: input.run,
          binding: binding!,
          signal,
        });
        if (result.kind === 'authorized') {
          permit = result.permit;
          return 'authorized';
        }
        if (result.kind === 'refused' || result.kind === 'denied') {
          // `refused` released the reservation in the same transaction.
          if (result.kind === 'refused') {
            facts.dispatch = 'not_sent';
          }
          override = { kind: 'refused', code: result.reason };
          return 'denied';
        }
        // `no_permit` is committed as dispatched: the row then reads `unknown`.
        if (result.kind === 'no_permit') {
          facts.settlement = 'unresolved';
        } else {
          markUnacknowledged(facts);
        }
        unacknowledged = true;
        return 'unknown';
      }),
    async invokeNative(nativeRequest) {
      const capped = { ...nativeRequest, maxOutputTokens };
      const preview =
        ctx.preview &&
        createPreviewHandoff<string>({
          ...PREVIEW_QUEUE,
          publish: ctx.preview.forStep({
            storyId,
            attemptId,
            stepId: request.stepId,
          }),
        });
      native = await ctx.invoker.invokeNative(capped as never, {
        ...(preview && { preview }),
        consume: (bytes) =>
          custody.consumePermit(permit!, binding!, signal, bytes).status ===
          'consumed',
        onEffectId: (id) => {
          if (identityConflict !== undefined) {
            return;
          }
          if (effectId === undefined) {
            effectId = id;
            markDispatchSent(facts);
            const builder = ensureLiveReceiptBuilder();
            if (builder !== undefined) {
              builder.withIdentity(id);
              registerObservationOnReceipt(builder, {
                kind: 'uncertain',
                binding: binding!,
                evidence: {
                  providerEffectId: id,
                  amountLexeme: null,
                  measurements: [],
                },
                actorId: input.userId,
                source: 'runtime',
                observedAt: new Date().toISOString(),
              });
            }
            effectWrite = custody
              .recordEffectId(
                db,
                { ...observed(), providerEffectId: id },
                liveSettleDeps(),
              )
              .catch(() => undefined);
            return;
          }
          if (effectId === id) {
            return;
          }
          identityConflict = { first: effectId, second: id };
          markDispatchConflict(facts);
          ensureLiveReceiptBuilder()?.withUnresolved({
            stage: 'unresolved',
            providerEffectId: effectId,
            reason: 'identity-conflict',
            identityConflict,
            diagnostic: { first: effectId, second: id },
          });
        },
      });
      if (native?.kind === 'ok') {
        markDispatchSent(facts);
      }
      // Bounded and never awaited: a slow broker cannot delay a paid step; drain rejections are contained.
      preview?.drain().catch(() => undefined);
      return native;
    },
    settleAttempt: (_attempt, seen) =>
      guard(async () => {
        const notSent = { kind: 'not-sent', acknowledged: true } as const;
        const open = {
          kind: 'unresolved',
          reason: 'possibly-dispatched',
        } as const;
        if (!seen.sent) {
          if (seen.authorized) {
            facts.settlement = 'unresolved';
            return open;
          }
          if (binding === undefined) {
            return notSent;
          }
          const released = await custody.releaseUnsentStep(db, {
            ...step,
            run: input.run,
          });
          if (
            released.status === 'committed' &&
            released.value.kind === 'released'
          ) {
            facts.dispatch = 'not_sent';
            return notSent;
          }
          markUnacknowledged(facts);
          unacknowledged = true;
          return open;
        }
        facts.settlement = 'unacknowledged';
        await effectWrite;
        let contradicted = identityConflict !== undefined;
        if (identityConflict !== undefined) {
          override = { kind: 'failed', code: 'provider-identity-conflict' };
        }
        const streamAmount =
          seen.cost.state === 'known' ? seen.cost.value : null;
        let evidence: StepEvidence = {
          providerEffectId: effectId ?? null,
          amountLexeme: identityConflict !== undefined ? null : streamAmount,
          measurements: identityConflict !== undefined ? [] : measured(native),
        };
        if (purposePolicy.transport === 'live') {
          const builder = ensureLiveReceiptBuilder();
          if (identityConflict !== undefined) {
            builder?.withUnresolved({
              stage: 'unresolved',
              providerEffectId: effectId ?? null,
              reason: 'identity-conflict',
              identityConflict,
              diagnostic: {
                first: identityConflict.first,
                second: identityConflict.second,
              },
            });
          } else if (effectId === undefined) {
            builder?.withUnresolved({
              stage: 'unresolved',
              providerEffectId: null,
              reason: 'missing-generation-id',
            });
            evidence = {
              providerEffectId: null,
              amountLexeme: null,
              measurements: measured(native),
            };
          } else if (ctx.generationLookup !== undefined) {
            const metadata = await ctx.generationLookup({
              generationId: effectId,
              modelId: purposePolicy.modelId,
              providerId: purposePolicy.providerId,
              deadlineAtMs: deadlineAt,
              signal,
            });
            if (metadata.kind === 'ok') {
              if (streamContradictsMetadata(native, metadata, streamAmount)) {
                contradicted = true;
                builder?.withUnresolved({
                  stage: 'unresolved',
                  providerEffectId: effectId,
                  reason: 'contradictory-receipt',
                  diagnostic: liveGenerationLookupDiagnostic(
                    effectId,
                    request,
                    input.try,
                    metadata,
                    'contradictory-receipt',
                  ),
                });
                evidence = {
                  providerEffectId: effectId,
                  amountLexeme: null,
                  measurements: measured(native),
                };
              } else {
                const lookupDiagnostic = liveGenerationLookupDiagnostic(
                  effectId,
                  request,
                  input.try,
                  metadata,
                  'qualified',
                );
                builder?.withMetadata(metadata, lookupDiagnostic);
                evidence = {
                  providerEffectId: effectId,
                  amountLexeme: metadata.totalCostLexeme,
                  measurements: metadataMeasurements(metadata),
                };
              }
            } else {
              builder?.withUnresolved({
                stage: 'unresolved',
                providerEffectId: effectId,
                reason: metadata.reason,
                diagnostic: {
                  ...liveGenerationLookupDiagnostic(
                    effectId,
                    request,
                    input.try,
                    metadata,
                    metadata.reason,
                  ),
                  ...(metadata.diagnostic ?? {}),
                },
              });
              evidence = {
                providerEffectId: effectId,
                amountLexeme: null,
                measurements: measured(native),
              };
            }
          } else {
            builder?.withUnresolved({
              stage: 'unresolved',
              providerEffectId: effectId,
              reason: 'lookup-unconfigured',
            });
          }
        }
        // Acceptance is decided once, here, before anything recoverable is stored: a sticky stop (invalid or
        // overrun quantity, unconfirmed cleanup) means the output is never accepted, whatever the native result says.
        const result =
          identityConflict === undefined &&
          seen.stop === undefined &&
          seen.result === 'accepted' &&
          native?.kind === 'ok'
            ? accepted(native)
            : undefined;
        const stored =
          result &&
          (await custody.storeResult(db, identity, {
            text: JSON.stringify(result),
            mediaType: 'application/json',
          }));
        // Null: an erasure is pending, so the answer was not stored and is not returned.
        const erased = stored === null;
        if (erased) {
          override = { kind: 'failed', code: 'content-erased' };
        }
        const observedAt = new Date().toISOString();
        const builtReceipt = liveReceiptBuilder?.build();
        const observationKind = settlementObservationKind(
          purposePolicy,
          evidence,
          builtReceipt,
        );
        if (!contradicted) {
          facts.inputTokens = tokenCount(evidence.measurements, 'input_tokens');
          facts.outputTokens = tokenCount(
            evidence.measurements,
            'output_tokens',
          );
        }
        if (liveReceiptBuilder !== undefined) {
          registerObservationOnReceipt(liveReceiptBuilder, {
            kind: observationKind,
            binding: binding!,
            evidence,
            actorId: input.userId,
            source: 'runtime',
            observedAt,
          });
        }
        let outcome: SettleStepInput['outcome'];
        if (erased) {
          outcome = { status: 'failed', reason: 'content-erased' };
        } else if (result && stored) {
          outcome = {
            status: result.kind as 'answer' | 'proposals',
            resultDigest: stored.digest,
          };
        } else {
          outcome = {
            status: seen.code === 'caller-abort' ? 'cancelled' : 'failed',
            reason:
              identityConflict !== undefined
                ? 'provider-identity-conflict'
                : (seen.stop ?? seen.code),
          };
        }
        const settled = await custody.settleStep(
          db,
          {
            ...observed(),
            evidence,
            outcome,
            ...(seen.quantity.state === 'known'
              ? { usageSummary: { totalTokens: seen.quantity.value } }
              : {}),
          },
          liveSettleDeps(),
        );
        if (settled.status !== 'committed') {
          unacknowledged = true;
          return open;
        }
        if (settled.value.kind === 'refused') {
          facts.settlement = 'refused';
          return open;
        }
        facts.settlement = settled.value.financialDisposition;
        // An erased result is settled but never returned.
        if (settled.value.reason === 'content-erased') {
          override = { kind: 'failed', code: 'content-erased' };
        }
        if (settled.value.financialDisposition === 'held') {
          return { kind: 'settled-held', reason: 'incompatible' };
        }
        if (settled.value.financialDisposition === 'unresolved') {
          return { kind: 'unresolved', reason: 'pending' };
        }
        if (identityConflict !== undefined) {
          return { kind: 'unresolved', reason: 'pending' };
        }
        const amount = evidence.amountLexeme;
        if (
          observationKind === 'final_charge' &&
          identityConflict === undefined &&
          effectId !== undefined &&
          amount !== null &&
          USD_DECIMAL.test(amount)
        ) {
          facts.costUsd = amount;
        }
        // Without a final charge and its effect id the money stays held: end the turn.
        return amount === null || effectId === undefined
          ? { kind: 'unresolved', reason: 'pending' }
          : { kind: 'settled-compatible', acknowledged: true };
      }),
  };

  const result = await stepOperation<Messages, Tools, never, unknown>(
    input.operationId,
    input.run,
    {
      ...request,
      finalOnly,
      logicalAttemptId: `${request.stepId}:${input.try}`,
    },
    ports,
    signal,
  );
  if (unacknowledged) {
    throw new StepUnacknowledged();
  }
  return override ?? (result as StepObservation);
}
