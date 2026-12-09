// Production step invoker (DUR §7.1 step 3). One guarded physical send per authorized step: the AI SDK single-consumer
// stream runs over the guarded transport, the one `fullStream` reader feeds the preview handoff and the early effect id,
// and the single completed step is mapped to the lane's structural result. No tool is executed by the SDK, no retry.

import { createHash } from 'node:crypto';
import { context } from '@opentelemetry/api';
import { suppressTracing } from '@opentelemetry/core';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import {
  APICallError,
  experimental_streamTextLowMemory as streamTextLowMemory,
  isStepCount,
  NoObjectGeneratedError,
  wrapLanguageModel,
} from 'ai';
import type {
  LanguageModelV4,
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { ModelMessage, OutputInterface, StepResult, ToolSet } from 'ai';
import type {
  LaneNativeRequest,
  LaneNativeResult,
} from './execute-generation.js';
import {
  costFromMetadata,
  laneContent,
  laneToolCalls,
  quantityFromUsage,
  tokensFromUsage,
} from './native-mapping.js';
import type { PreviewHandoff } from './preview-handoff.js';
import { createStreamGuard } from './stream-guard.js';
import type { StreamGuard, StreamGuardCaps } from './stream-guard.js';
import type { SendContext, Transport } from './transport.js';

export type StepRequest = LaneNativeRequest<
  ModelMessage,
  ToolSet,
  OutputInterface
> & {
  /** The output cap the price quote was made for; sent to the provider so the quote binds it. */
  readonly maxOutputTokens: number;
};
export type StepResultMapped = LaneNativeResult<ModelMessage, unknown>;

export type StepInvokerConfig = {
  readonly transport: Transport;
  /** The provider model id, for example `openai/gpt-4o-mini`. */
  readonly model: string;
  /** Provider routing sent with every request (fixed by the caller, never request-derived). */
  readonly routing: Readonly<Record<string, unknown>>;
  readonly caps: StreamGuardCaps;
  /** Bounded wait for the source cancellation acknowledgement after a stop. Default 2000. */
  readonly cleanupMs?: number;
  /** Native SDK stream stall bounds in ms (`timeout.firstChunkMs` / `timeout.chunkMs`); unset means no stall bound. */
  readonly timeout?: StepTimeout;
};
/** The SDK's own streaming timeouts; the overall deadline stays with the lane's abort signal. */
export type StepTimeout = {
  readonly firstChunkMs?: number;
  readonly chunkMs?: number;
};
export type StepContext = {
  /** Synchronous permit port: the exact request bytes; `false` sends nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Fire-and-forget effect id sink for the header or `response-metadata` id. */
  /** May be called more than once (header id, then response-metadata id), possibly with the same id: the port must be idempotent. */
  readonly onEffectId: (id: string) => void | Promise<void>;
  /** Optional best-effort preview handoff; never affects the step. */
  readonly preview?: PreviewHandoff<string>;
};
export type PreparedWire = {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly size: number;
};
export interface StepInvoker {
  /** Serializes the request exactly as it would be sent, without any send, permit or network call. */
  prepareWire(request: StepRequest): Promise<PreparedWire>;
  invokeNative(
    request: StepRequest,
    ctx: StepContext,
  ): Promise<StepResultMapped>;
}

/** The specimen classification: an object failure keeps its usage; a retryable API failure is transient. */
export function nativeFailure(error: unknown): StepResultMapped {
  if (NoObjectGeneratedError.isInstance(error) && error.usage !== undefined) {
    return {
      kind: 'error',
      transient: false,
      quantity: quantityFromUsage(error.usage),
      tokens: tokensFromUsage(error.usage),
      cost: { state: 'absent' },
      cleanup: 'confirmed',
    };
  }
  return {
    kind: 'error',
    transient: APICallError.isInstance(error) && error.isRetryable,
    quantity: { state: 'absent' },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
  };
}

/**
 * Reports the first non-empty `response-metadata` id without touching or delaying the stream. The wrapper forwards
 * `cancel` to the source reader, so the guard's cancel acknowledgement is the source's, not a pipe's.
 */
function effectIdPeek(
  onEffectId: StepContext['onEffectId'],
): LanguageModelV4Middleware {
  let reported = false;
  const report = (part: LanguageModelV4StreamPart): void => {
    if (
      reported ||
      part.type !== 'response-metadata' ||
      typeof part.id !== 'string' ||
      part.id === ''
    ) {
      return;
    }
    reported = true;
    const id = part.id;
    queueMicrotask(() => {
      try {
        void Promise.resolve(onEffectId(id)).catch(() => undefined);
      } catch {
        // the effect-id port never reaches the consumer path
      }
    });
  };
  return {
    specificationVersion: 'v4',
    async wrapStream({ doStream }) {
      const result = await doStream();
      const source = result.stream.getReader();
      const stream = new ReadableStream<LanguageModelV4StreamPart>(
        {
          async pull(controller) {
            const next = await source.read();
            if (next.done) {
              controller.close();
              return;
            }
            report(next.value);
            controller.enqueue(next.value);
          },
          cancel: (reason) => source.cancel(reason),
        },
        { highWaterMark: 0 },
      );
      return { ...result, stream };
    },
  };
}

const utf8 = new TextEncoder();
const CLEANUP_MS = 2000;

const callOptions = (request: StepRequest, timeout?: StepTimeout) => ({
  instructions: request.instructions,
  messages: [...request.messages],
  ...(request.tools === undefined ? {} : { tools: request.tools }),
  toolChoice: request.toolChoice,
  maxOutputTokens: request.maxOutputTokens,
  ...(request.output === undefined ? {} : { output: request.output }),
  stopWhen: isStepCount(1),
  maxRetries: 0,
  abortSignal: request.abortSignal,
  ...(timeout === undefined ? {} : { timeout }),
  include: { requestBody: false, requestMessages: false, rawChunks: false },
});

/**
 * Runs one step on `base` under `guard` and maps the single completed step. The one `fullStream` reader is the only
 * consumer; the step result arrives through `onStepEnd`, so no field needs a second reader.
 */
async function runStep(
  base: LanguageModelV4,
  guard: StreamGuard,
  request: StepRequest,
  ctx: StepContext,
  cleanupMs: number,
  timeout?: StepTimeout,
): Promise<StepResultMapped> {
  const model = wrapLanguageModel({
    model: base,
    middleware: [guard.middleware, effectIdPeek(ctx.onEffectId)],
  });
  let step: StepResult<ToolSet, never> | undefined;
  const errors: unknown[] = [];
  const result = streamTextLowMemory({
    ...callOptions(request, timeout),
    model,
    onStepEnd: (event) => {
      step = event as unknown as StepResult<ToolSet, never>;
    },
    onError: ({ error }) => void errors.push(error),
  });
  const reader = result.fullStream.getReader();
  let cancelled: Promise<void> | undefined;
  const stop = (): void => {
    guard.stop('stopped');
    cancelled ??= reader.cancel().catch(() => undefined);
  };
  if (request.abortSignal.aborted) {
    stop();
  } else {
    request.abortSignal.addEventListener('abort', stop, { once: true });
  }

  let streamError: unknown;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        break;
      }
      const part = next.value;
      if (part.type === 'text-delta') {
        ctx.preview?.offer(part.text, utf8.encode(part.text).byteLength);
      } else if (part.type === 'error') {
        streamError ??= part.error;
      }
    }
  } catch (error) {
    streamError ??= error;
  }
  request.abortSignal.removeEventListener('abort', stop);

  const pending = [
    cancelled,
    guard.sourceCancellation()?.catch(() => undefined),
  ].filter((p) => p !== undefined);
  let cleanup: 'confirmed' | 'unconfirmed' = 'confirmed';
  if (pending.length > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    cleanup = await Promise.race([
      Promise.all(pending).then(() => 'confirmed' as const),
      new Promise<'unconfirmed'>((resolve) => {
        timer = setTimeout(() => resolve('unconfirmed'), cleanupMs);
      }),
    ]);
    clearTimeout(timer);
  }

  const failure = streamError ?? errors[0];
  if (failure !== undefined || step === undefined) {
    return { ...nativeFailure(failure), cleanup };
  }
  try {
    const object =
      request.output !== undefined && step.finishReason === 'stop'
        ? await request.output.parseCompleteOutput(
            { text: step.text },
            {
              response: step.response,
              usage: step.usage,
              finishReason: step.finishReason,
            },
          )
        : undefined;
    return {
      kind: 'ok',
      finishReason: step.finishReason,
      toolCalls: laneToolCalls(step.toolCalls),
      content: laneContent(step.content),
      responseMessages: step.response
        .messages as unknown as readonly ModelMessage[],
      ...(request.output !== undefined && step.finishReason === 'stop'
        ? { object }
        : {}),
      quantity: quantityFromUsage(step.usage),
      tokens: tokensFromUsage(step.usage),
      cost: costFromMetadata(step.providerMetadata),
      cleanup,
    };
  } catch (error) {
    return { ...nativeFailure(error), cleanup };
  }
}

/**
 * The same production step path over an already built model (for example a typed test model). Production code uses
 * `createStepInvoker`, which builds the model from the guarded transport.
 */
export function invokeStepOnModel(
  model: LanguageModelV4,
  caps: StreamGuardCaps,
  request: StepRequest,
  ctx: StepContext,
  cleanupMs: number = CLEANUP_MS,
  timeout?: StepTimeout,
): Promise<StepResultMapped> {
  return runStep(
    model,
    createStreamGuard(caps),
    request,
    ctx,
    cleanupMs,
    timeout,
  );
}

/**
 * Spend safety: a funded step must never let the provider fall back to another route.
 * Fallbacks must be disabled, the provider allowlist non-empty, and zero data retention required.
 */
function assertStrictRouting(routing: Readonly<Record<string, unknown>>): void {
  const only = routing.only;
  const strict =
    routing.allow_fallbacks === false &&
    routing.require_parameters === true &&
    routing.data_collection === 'deny' &&
    routing.zdr === true &&
    Array.isArray(only) &&
    only.length > 0 &&
    only.every((item) => typeof item === 'string' && item.length > 0);
  if (!strict) {
    throw new TypeError(
      'step invoker routing must set allow_fallbacks: false, require_parameters: true, data_collection: deny, zdr: true and a non-empty only list',
    );
  }
}

export function createStepInvoker(config: StepInvokerConfig): StepInvoker {
  assertStrictRouting(config.routing);
  const { transport } = config;
  const cleanupMs = config.cleanupMs ?? CLEANUP_MS;
  const modelFor = (send: SendContext): LanguageModelV4 => {
    const { baseURL, apiKey } = transport.providerSettings();
    const provider = createOpenRouter({
      apiKey,
      baseURL,
      compatibility: 'strict',
      fetch: transport.fetchFor(send),
    });
    return provider.chat(config.model, {
      provider: { ...config.routing },
      usage: { include: true },
    });
  };

  return {
    async prepareWire(request) {
      return context.with(suppressTracing(context.active()), async () => {
        const capture: { bytes?: Uint8Array } = {};
        const base = modelFor({
          consume: () => false,
          onEffectId: () => undefined,
          signal: request.abortSignal,
          capture,
        });
        const model = wrapLanguageModel({
          model: base,
          middleware: [createStreamGuard(config.caps).middleware],
        });
        const errors: unknown[] = [];
        const result = streamTextLowMemory({
          ...callOptions(request),
          model,
          onError: ({ error }) => void errors.push(error),
        });
        const reader = result.fullStream.getReader();
        try {
          for (;;) {
            if ((await reader.read()).done) {
              break;
            }
          }
        } catch (error) {
          errors.push(error);
        }
        if (capture.bytes === undefined) {
          const originalError = errors[0];
          if (originalError instanceof Error) {
            throw originalError;
          }
          if (originalError === null || originalError === undefined) {
            throw new Error('wire not captured');
          }
          throw new Error('wire not captured', { cause: originalError });
        }
        const bytes = capture.bytes;
        return {
          bytes,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          size: bytes.byteLength,
        };
      });
    },

    invokeNative(request, ctx) {
      const guard = createStreamGuard(config.caps);
      const base = modelFor({
        consume: ctx.consume,
        onEffectId: ctx.onEffectId,
        signal: request.abortSignal,
        guard,
      });
      return runStep(base, guard, request, ctx, cleanupMs, config.timeout);
    },
  };
}
