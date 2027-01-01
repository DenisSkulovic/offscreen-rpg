import { APICallError } from 'ai';
import type {
  LanguageModelUsage,
  ProviderMetadata,
  StepResult,
  ToolSet,
} from 'ai';
import { findAccountRefusal } from './account-refusal.rules.js';
import type {
  CompletedStep,
  NativeCost,
  NativeResult,
  NativePart,
  NativeQuantity,
  NativeTokens,
  NativeToolCall,
} from './step-result.types.js';
import type { StepRequest } from './step.types.js';

export interface ReadStep {
  readonly step: CompletedStep | undefined;
  /** The stream's first error, if it had one. */
  readonly failure: unknown;
  readonly cleanup: 'confirmed' | 'unconfirmed';
  readonly hasOtherCalls?: boolean | undefined;
}

type StatedUsage =
  | (Pick<LanguageModelUsage, 'totalTokens' | 'raw'> & {
      readonly inputTokenDetails?: Pick<
        LanguageModelUsage['inputTokenDetails'],
        'noCacheTokens'
      >;
    })
  | undefined;

/** The provider's reasons that mean tool calls. */
const CALLS_FINISH: ReadonlySet<string> = new Set([
  'tool_calls',
  'function_call',
]);

/** The completed step or its failure; what a completed step stated of its cost and tokens holds either way (MOD-21). */
export async function toNativeResult(
  request: StepRequest,
  { step, failure, cleanup, hasOtherCalls }: ReadStep,
): Promise<NativeResult> {
  if (step === undefined) {
    return { ...toNativeFailure(failure), cleanup };
  }
  if (failure !== undefined) {
    return toFailedAfterReply(step, failure, cleanup);
  }
  try {
    return await toCompleted(request, step, { cleanup, hasOtherCalls });
  } catch (error) {
    return toFailedAfterReply(step, error, cleanup);
  }
}

/**
 * The total token count, when it is usable (MOD-116). A bare zero with no raw provider usage and no token detail is the
 * OpenRouter adapter's default for an omitted usage block, so it is absent and not an observed zero (MOD-117).
 */
export function quantityFromUsage(usage: StatedUsage): NativeQuantity {
  const total = usage?.totalTokens;
  if (total === undefined) {
    return { state: 'absent' };
  }
  if (!Number.isSafeInteger(total) || total < 0) {
    return { state: 'unresolved' };
  }
  if (isAdapterZero(total, usage)) {
    return { state: 'absent' };
  }
  return { state: 'known', value: total };
}

/**
 * Input and output counts from the provider's own usage block (`raw`). The SDK's `inputTokens`/`outputTokens` are not
 * read: the adapter defaults them to zero when the provider reports nothing. No sum, difference or estimate (MOD-19).
 */
export function tokensFromUsage(
  usage: Pick<LanguageModelUsage, 'raw'> | undefined,
): NativeTokens {
  const raw: unknown = usage?.raw;
  const prompt = findField(raw, 'prompt_tokens_details');
  const completion = findField(raw, 'completion_tokens_details');
  return {
    ...toCount('input', findCount(raw, 'prompt_tokens')),
    ...toCount('output', findCount(raw, 'completion_tokens')),
    ...toCount('cachedInput', findCount(prompt, 'cached_tokens')),
    ...toCount('reasoning', findCount(completion, 'reasoning_tokens')),
  };
}

/** The cost the reply stated: known when finite and nonnegative, absent when missing, unresolved when malformed (MOD-122). */
export function costFromMetadata(
  metadata: ProviderMetadata | undefined,
): NativeCost {
  const cost = findStatedCost(metadata?.openrouter?.usage);
  if (cost === undefined || cost === null) {
    return { state: 'absent' };
  }
  if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
    return { state: 'known', value: String(cost) };
  }
  return { state: 'unresolved' };
}

/** Native tool calls to the step's structural calls. Never reads a result, approval or output. */
export function toNativeToolCalls(
  calls: StepResult<ToolSet, never>['toolCalls'],
): NativeToolCall[] {
  return calls.map((call) => ({
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    input: call.input as unknown,
    ...(call.dynamic === true ? { dynamic: true } : {}),
    ...(call.invalid === true ? { invalid: true } : {}),
  }));
}

/** Native content parts to the step's structural parts (type, text, and for tool calls the id and provider metadata). */
export function toNativeContent(
  content: StepResult<ToolSet, never>['content'],
): NativePart[] {
  return content.map((part) => ({
    type: part.type,
    ...(part.type === 'text' || part.type === 'reasoning'
      ? { text: part.text }
      : {}),
    // Trusted native provenance for the continuation marker: the call id and the adapter's own metadata.
    ...(part.type === 'tool-call'
      ? {
          toolCallId: part.toolCallId,
          ...(part.providerMetadata === undefined
            ? {}
            : { providerMetadata: part.providerMetadata }),
        }
      : {}),
  }));
}

/** The reply had arrived: what it stated is kept, and its output is not used (MOD-21, MOD-52, MOD-116, MOD-168). */
function toFailedAfterReply(
  step: CompletedStep,
  failure: unknown,
  cleanup: ReadStep['cleanup'],
): NativeResult {
  return {
    ...toNativeFailure(failure),
    finishReason: findFinishReason(step),
    quantity: quantityFromUsage(step.usage),
    cost: costFromMetadata(step.providerMetadata),
    tokens: tokensFromUsage(step.usage),
    cleanup,
  };
}

/** A retryable API failure is transient; a failure states no counts and no cost. */
function toNativeFailure(error: unknown): NativeResult {
  return {
    kind: 'error',
    transient: APICallError.isInstance(error) && error.isRetryable,
    ...(APICallError.isInstance(error) && toStatedError(error)),
    quantity: { state: 'absent' },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
  };
}

function toStatedError({ statusCode, responseBody }: APICallError) {
  const accountRefusal = findAccountRefusal(statusCode, responseBody);
  return {
    ...(statusCode !== undefined && { status: statusCode }),
    ...(accountRefusal !== undefined && { accountRefusal }),
  };
}

async function toCompleted(
  request: StepRequest,
  step: CompletedStep,
  { cleanup, hasOtherCalls }: Pick<ReadStep, 'cleanup' | 'hasOtherCalls'>,
): Promise<NativeResult> {
  const finishReason = findFinishReason(step);
  const parsed = request.output !== undefined && finishReason === 'stop';
  const object: unknown = parsed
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
    finishReason,
    toolCalls: toNativeToolCalls(step.toolCalls),
    content: toNativeContent(step.content),
    responseMessages: step.response.messages,
    ...(parsed ? { object } : {}),
    ...(hasOtherCalls === true && { hasOtherCalls }),
    quantity: quantityFromUsage(step.usage),
    tokens: tokensFromUsage(step.usage),
    cost: costFromMetadata(step.providerMetadata),
    cleanup,
  };
}

/** The provider's own reason: the adapter makes `tool-calls` of a missing or unknown one when there are calls (MOD-14, MOD-123, MOD-176). */
function findFinishReason({
  finishReason,
  rawFinishReason,
}: CompletedStep): string | undefined {
  if (rawFinishReason === undefined) {
    return undefined;
  }
  if (finishReason !== 'tool-calls' || CALLS_FINISH.has(rawFinishReason)) {
    return finishReason;
  }
  return rawFinishReason === 'stop' ? 'stop' : 'other';
}

function isAdapterZero(total: number, usage: StatedUsage): boolean {
  return (
    total === 0 &&
    usage?.raw === undefined &&
    usage?.inputTokenDetails?.noCacheTokens === undefined
  );
}

function toCount(
  name: keyof NativeTokens,
  count: number | undefined,
): NativeTokens {
  return count === undefined ? {} : { [name]: count };
}

function findCount(source: unknown, key: string): number | undefined {
  const value = findField(source, key);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

/** The cost field of the adapter's usage block, if the block states one. */
function findStatedCost(usage: unknown): unknown {
  return Array.isArray(usage) ? undefined : findField(usage, 'cost');
}

function findField(source: unknown, key: string): unknown {
  return typeof source === 'object' && source !== null
    ? Object.entries(source).find(([name]) => name === key)?.[1]
    : undefined;
}
