/**
 * Native synthetic model for the storyteller workload. Worker side only: it is
 * never imported by the Workflow closure. No network, no tools, no input-
 * dependent behavior beyond shape validation.
 */
import type {
  EmbeddingModelV4,
  ImageModelV4,
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  ProviderV4,
} from '@ai-sdk/provider';
import { Context } from '@temporalio/activity';
import { AiSdkPlugin } from '@temporalio/vercel-ai-sdk';
import {
  COMPLETED_TEXT,
  INPUT_LIMIT,
  INSTRUCTIONS,
  MODEL_ID,
} from '../workloads/storyteller/profile.js';

export type SyntheticPhase = 'started' | 'completed' | 'failed';

/** Bounded static observation. Never carries prompt, result or error text. */
export interface SyntheticObservation {
  readonly phase: SyntheticPhase;
  readonly workflowId: string | null;
  readonly runId: string | null;
  readonly activityId: string | null;
  readonly attempt: number | null;
}

export type SyntheticObserver = (observation: SyntheticObservation) => void;

function refusal(code: string): Error {
  const error = new Error(code);
  error.name = 'SyntheticModelRefusal';
  return error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function userText(content: unknown): string | null {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content) || content.length !== 1) return null;
  const part: unknown = content[0];
  if (!isRecord(part) || part.type !== 'text' || typeof part.text !== 'string') {
    return null;
  }
  if (Object.keys(part).some((key) => key !== 'type' && key !== 'text')) return null;
  return part.text;
}

/** Validate the exact fixed prompt shape; throws a static refusal otherwise. */
export function assertSyntheticOptions(options: unknown): void {
  if (!isRecord(options)) throw refusal('unsupported-options');
  const { prompt, tools, toolChoice, responseFormat, providerOptions } = options;
  if (Array.isArray(tools) ? tools.length !== 0 : tools !== undefined) {
    throw refusal('tools-refused');
  }
  if (
    toolChoice !== undefined &&
    !(isRecord(toolChoice) && exactKeys(toolChoice, ['type']) && toolChoice.type === 'auto')
  ) {
    throw refusal('tool-choice-refused');
  }
  if (
    responseFormat !== undefined &&
    !(isRecord(responseFormat) && responseFormat.type === 'text')
  ) {
    throw refusal('response-format-refused');
  }
  if (
    providerOptions !== undefined &&
    !(isRecord(providerOptions) && Object.keys(providerOptions).length === 0)
  ) {
    throw refusal('provider-options-refused');
  }
  if (options.files !== undefined) throw refusal('files-refused');
  if (!Array.isArray(prompt) || prompt.length !== 2) {
    throw refusal('unexpected-prompt');
  }
  const system: unknown = prompt[0];
  const user: unknown = prompt[1];
  if (
    !isRecord(system) ||
    !exactKeys(system, ['role', 'content']) ||
    system.role !== 'system' ||
    system.content !== INSTRUCTIONS
  ) {
    throw refusal('unexpected-system');
  }
  if (
    !isRecord(user) ||
    !exactKeys(user, ['role', 'content']) ||
    user.role !== 'user'
  ) {
    throw refusal('unexpected-user');
  }
  const text = userText(user.content);
  if (text === null) throw refusal('nontext-content');
  if (text.length > INPUT_LIMIT || text.trim().length === 0) {
    throw refusal('input-bounds');
  }
}

function activityIdentity(): Omit<SyntheticObservation, 'phase'> {
  try {
    const info = Context.current().info;
    return {
      workflowId: info.workflowExecution?.workflowId ?? null,
      runId: info.workflowExecution?.runId ?? null,
      activityId: info.activityId,
      attempt: info.attempt,
    };
  } catch {
    return { workflowId: null, runId: null, activityId: null, attempt: null };
  }
}

function emit(observe: SyntheticObserver | undefined, phase: SyntheticPhase): void {
  if (observe === undefined) return;
  try {
    observe({ phase, ...activityIdentity() });
  } catch {
    // Observer failure must not change the effect result.
  }
}

function createLanguageModel(observe?: SyntheticObserver): LanguageModelV4 {
  return {
    specificationVersion: 'v4',
    provider: 'storyteller-synthetic',
    modelId: MODEL_ID,
    supportedUrls: {},
    async doGenerate(
      options: LanguageModelV4CallOptions,
    ): Promise<LanguageModelV4GenerateResult> {
      emit(observe, 'started');
      try {
        assertSyntheticOptions(options);
      } catch (error) {
        emit(observe, 'failed');
        throw error;
      }
      emit(observe, 'completed');
      return {
        content: [{ type: 'text', text: COMPLETED_TEXT }],
        finishReason: { unified: 'stop', raw: undefined },
        usage: {
          inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 0, text: 0, reasoning: 0 },
        },
        warnings: [],
      };
    },
    async doStream(): Promise<never> {
      throw refusal('streaming-refused');
    },
  };
}

export function createSyntheticProvider(observe?: SyntheticObserver): ProviderV4 {
  return {
    specificationVersion: 'v4',
    languageModel(modelId: string): LanguageModelV4 {
      if (modelId !== MODEL_ID) throw refusal('unknown-model');
      return createLanguageModel(observe);
    },
    embeddingModel(): EmbeddingModelV4 {
      throw refusal('embedding-refused');
    },
    imageModel(): ImageModelV4 {
      throw refusal('image-refused');
    },
  };
}

/** Native plugin: refusing download, no MCP factories. */
export function createSyntheticPlugin(observe?: SyntheticObserver): AiSdkPlugin {
  return new AiSdkPlugin({
    modelProvider: createSyntheticProvider(observe),
    async download(): Promise<never> {
      throw refusal('download-refused');
    },
  });
}
