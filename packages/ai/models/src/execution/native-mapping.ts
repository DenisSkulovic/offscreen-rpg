// The shared native mapping helpers for `invokeNative` compositions (step invoker, fixtures, activities).
// Pure and type-only against `ai`: no runtime SDK import, so the offline guard in an importing test
// still runs before any SDK module loads.
import type {
  LanguageModelUsage,
  ProviderMetadata,
  StepResult,
  ToolSet,
} from 'ai';
import type {
  LaneCost,
  LanePart,
  LaneQuantity,
  LaneTokens,
  LaneToolCall,
} from './result.js';

/**
 * The ONE usage to quantity mapping. Only present, finite SDK usage is counted:
 * - `totalTokens` a finite nonnegative safe integer: known;
 * - `totalTokens` undefined (provider omitted usage): absent, never zero;
 * - `totalTokens` present but NaN, infinite, negative, fractional or unsafe: unresolved;
 * - a bare zero total with no raw provider usage and no token detail is the real OpenRouter adapter's default for
 *   an omitted usage block (observed at the pinned version), not an observation: absent, never zero. An explicit
 *   provider zero carries `raw` and/or detail counts and stays known 0.
 * No sum or fallback is inferred from the other fields.
 */
export function quantityFromUsage(
  usage:
    | (Pick<LanguageModelUsage, 'totalTokens' | 'raw'> & {
        readonly inputTokenDetails?: Pick<
          LanguageModelUsage['inputTokenDetails'],
          'noCacheTokens'
        >;
      })
    | undefined,
): LaneQuantity {
  const total = usage?.totalTokens;
  if (total === undefined) {
    return { state: 'absent' };
  }
  if (!Number.isSafeInteger(total) || total < 0) {
    return { state: 'unresolved' };
  }
  if (
    total === 0 &&
    usage?.raw === undefined &&
    usage?.inputTokenDetails?.noCacheTokens === undefined
  ) {
    return { state: 'absent' };
  }
  return { state: 'known', value: total };
}

/**
 * Input and output counts from the provider's own usage block (`raw`). The SDK's `inputTokens`/`outputTokens` are not
 * read: the adapter defaults them to zero when the provider reports nothing. No sum, difference or estimate.
 */
export function tokensFromUsage(
  usage: Pick<LanguageModelUsage, 'raw'> | undefined,
): LaneTokens {
  const raw: unknown = usage?.raw;
  const input = countAt(raw, 'prompt_tokens');
  const output = countAt(raw, 'completion_tokens');
  const cachedInput = countAt(
    fieldOf(raw, 'prompt_tokens_details'),
    'cached_tokens',
  );
  const reasoning = countAt(
    fieldOf(raw, 'completion_tokens_details'),
    'reasoning_tokens',
  );
  return {
    ...(input === undefined ? {} : { input }),
    ...(output === undefined ? {} : { output }),
    ...(cachedInput === undefined ? {} : { cachedInput }),
    ...(reasoning === undefined ? {} : { reasoning }),
  };
}

const fieldOf = (source: unknown, key: string): unknown =>
  typeof source === 'object' && source !== null
    ? Object.entries(source).find(([name]) => name === key)?.[1]
    : undefined;

function countAt(source: unknown, key: string): number | undefined {
  const value = fieldOf(source, key);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

/**
 * The cost mapping. Only a present, finite, nonnegative provider-reported cost is known; a missing cost is
 * absent (never zero), a present malformed cost is unresolved.
 */
export function costFromMetadata(
  metadata: ProviderMetadata | undefined,
): LaneCost {
  const usage = metadata?.openrouter?.usage;
  if (typeof usage !== 'object' || usage === null || Array.isArray(usage)) {
    return { state: 'absent' };
  }
  const cost = Object.entries(usage).find(([key]) => key === 'cost')?.[1];
  if (cost === undefined || cost === null) {
    return { state: 'absent' };
  }
  if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
    return { state: 'known', value: String(cost) };
  }
  return { state: 'unresolved' };
}

/** Native tool calls to the lane's structural calls. Never reads a result, approval or output. */
export function laneToolCalls(
  calls: StepResult<ToolSet, never>['toolCalls'],
): LaneToolCall[] {
  return calls.map((call) => ({
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    input: call.input as unknown,
    ...(call.dynamic === true ? { dynamic: true } : {}),
    ...(call.invalid === true ? { invalid: true } : {}),
  }));
}

/** Native content parts to the lane's structural parts (type, text, and for tool calls the id and provider metadata). */
export function laneContent(
  content: StepResult<ToolSet, never>['content'],
): LanePart[] {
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
