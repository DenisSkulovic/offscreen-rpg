import { context } from '@opentelemetry/api';
import { suppressTracing } from '@opentelemetry/core';
import { createOpenRouter } from '@openrouter/ai-sdk-provider';
import {
  experimental_streamTextLowMemory as streamTextLowMemory,
  isStepCount,
  wrapLanguageModel,
} from 'ai';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { TextStreamPart, ToolSet } from 'ai';
import type { ModelSettings } from '../../schemas/model-settings.schema.js';
import type { GuardedTransportClient } from '../transport/guarded-transport.client.js';
import type { SendContext } from '../transport/transport.types.js';
import type { CompletedStep } from './step-result.types.js';
import type { StreamGuardState } from './stream-guard.state.js';
import type { ToolInputState } from './tool-input.state.js';
import type { StepContext, StepRequest, StepTimeout } from './step.types.js';

export type StepStreamReader = ReadableStreamDefaultReader<
  TextStreamPart<ToolSet>
>;

/** What the one stream reports apart from its parts. */
export interface StreamHooks {
  readonly timeout?: StepTimeout;
  /** Keeps the tool-call inputs as the provider sends them. */
  readonly inputs?: Pick<ToolInputState, 'middleware'>;
  readonly onStepEnd?: (step: CompletedStep) => void;
  readonly onError: (error: unknown) => void;
}

/** The provider's model through the pinned AI SDK adapter, over the closed transport; it executes no tool and never retries (MOD-10, MOD-11). */
export class ProviderModelClient {
  constructor(
    private readonly transport: Pick<
      GuardedTransportClient,
      'buildFetch' | 'providerSettings'
    >,
    /** The provider model id, for example `openai/gpt-6-luna`. */
    private readonly model: string,
    /** Provider routing sent with every request (from the model's settings, never request-derived). */
    private readonly routing: Readonly<Record<string, unknown>>,
    private readonly reasoning?: ModelSettings['reasoning'],
  ) {}

  /** Opens the one guarded stream of a step; its caller is the only reader. */
  openStream(
    request: StepRequest,
    ports: Pick<StepContext, 'consume' | 'onEffectId'>,
    guard: StreamGuardState,
    hooks: StreamHooks,
  ): StepStreamReader {
    const send = {
      consume: ports.consume,
      onEffectId: ports.onEffectId,
      signal: request.abortSignal,
      guard,
    };
    return this.streamThrough(request, send, guard, hooks);
  }

  /** The bytes the request would be sent as, with no send, no permit and no span (MOD-7, MOD-47, MOD-91). */
  async captureWire(
    request: StepRequest,
    guard: StreamGuardState,
  ): Promise<Uint8Array> {
    return await context.with(suppressTracing(context.active()), async () => {
      const captured: Uint8Array[] = [];
      const send = {
        consume: () => false,
        onEffectId: () => undefined,
        signal: request.abortSignal,
        onCapture: (bytes: Uint8Array) => void captured.push(bytes),
      };
      const errors: unknown[] = [];
      const reader = this.streamThrough(request, send, guard, {
        onError: (error) => void errors.push(error),
      });
      await this.drain(reader, errors);
      return this.requireCaptured(captured[0], errors[0]);
    });
  }

  private streamThrough(
    request: StepRequest,
    send: SendContext,
    guard: StreamGuardState,
    hooks: StreamHooks,
  ): StepStreamReader {
    const { inputs, onStepEnd, onError, timeout } = hooks;
    const model = wrapLanguageModel({
      model: this.modelFor(send),
      middleware: [guard.middleware, ...(inputs ? [inputs.middleware] : [])],
    });
    const result = streamTextLowMemory({
      ...this.buildCallOptions(request, timeout),
      model,
      ...(onStepEnd && { onStepEnd }),
      onError: ({ error }) => {
        onError(error);
      },
    });
    return result.stream.getReader();
  }

  private buildCallOptions(request: StepRequest, timeout?: StepTimeout) {
    return {
      instructions: request.instructions,
      messages: [...request.messages],
      ...(request.tools !== undefined && {
        tools: request.tools,
        toolChoice: 'auto' as const,
      }),
      maxOutputTokens: request.maxOutputTokens,
      ...(request.output !== undefined && { output: request.output }),
      stopWhen: isStepCount(1),
      maxRetries: 0,
      abortSignal: request.abortSignal,
      ...(timeout !== undefined && { timeout }),
      include: { requestBody: false, requestMessages: false, rawChunks: false },
    };
  }

  private modelFor(send: SendContext): LanguageModelV4 {
    const { baseURL, apiKey } = this.transport.providerSettings();
    const provider = createOpenRouter({
      apiKey,
      baseURL,
      compatibility: 'strict',
      fetch: this.transport.buildFetch(send),
    });
    return provider.chat(this.model, {
      provider: { ...this.routing },
      usage: { include: true },
      ...(this.reasoning === 'off' && { reasoning: { effort: 'none' } }),
    });
  }

  private async drain(
    reader: StepStreamReader,
    errors: unknown[],
  ): Promise<void> {
    try {
      for (;;) {
        if ((await reader.read()).done) {
          break;
        }
      }
    } catch (error) {
      errors.push(error);
    }
  }

  private requireCaptured(
    bytes: Uint8Array | undefined,
    originalError: unknown,
  ): Uint8Array {
    if (bytes !== undefined) {
      return bytes;
    }
    if (originalError instanceof Error) {
      throw originalError;
    }
    if (originalError === null || originalError === undefined) {
      throw new Error('wire not captured');
    }
    throw new Error('wire not captured', { cause: originalError });
  }
}
