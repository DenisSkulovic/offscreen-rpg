// AGF-01 T02: the shared native mapping helpers for `invokeNative` compositions (T02 harness, AGF-05 fixtures,
// AGF-06 activities). Pure and type-only against `ai`: no runtime SDK import, so the offline guard in the
// importing test still runs before any SDK module loads. Erasable TypeScript only.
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
  LaneToolCall,
} from '../../../dist/execution/execute-generation.js';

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
  if (total === undefined) return { state: 'absent' };
  if (!Number.isSafeInteger(total) || total < 0) return { state: 'unresolved' };
  if (
    total === 0 &&
    usage?.raw === undefined &&
    usage?.inputTokenDetails?.noCacheTokens === undefined
  )
    return { state: 'absent' };
  return { state: 'known', value: total };
}

/**
 * The cost mapping. Only a present, finite, nonnegative provider-reported cost is known; a missing cost is
 * absent (never zero), a present malformed cost is unresolved.
 */
export function costFromMetadata(
  metadata: ProviderMetadata | undefined,
): LaneCost {
  const usage = metadata?.['openrouter']?.['usage'];
  if (typeof usage !== 'object' || usage === null || Array.isArray(usage))
    return { state: 'absent' };
  const cost = Object.entries(usage).find(([key]) => key === 'cost')?.[1];
  if (cost === undefined || cost === null) return { state: 'absent' };
  if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0)
    return { state: 'known', value: String(cost) };
  return { state: 'unresolved' };
}

/** Native tool calls to the lane's structural calls. Never reads a result, approval or output. */
export function laneToolCalls(
  calls: StepResult<ToolSet, never>['toolCalls'],
): LaneToolCall[] {
  return calls.map((call) => ({
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    input: call.input,
    ...(call.providerExecuted === true ? { providerExecuted: true } : {}),
    ...(call.dynamic === true ? { dynamic: true } : {}),
    ...(call.invalid === true ? { invalid: true } : {}),
  }));
}

/** Native content parts to the lane's structural parts (type, text, provider-executed flag, and for tool calls the id and provider metadata). */
export function laneContent(
  content: StepResult<ToolSet, never>['content'],
): LanePart[] {
  return content.map((part) => ({
    type: part.type,
    ...(part.type === 'text' || part.type === 'reasoning'
      ? { text: part.text }
      : {}),
    ...('providerExecuted' in part && part.providerExecuted === true
      ? { providerExecuted: true }
      : {}),
    // Trusted native provenance for the continuation marker: the call id and the adapter's own metadata.
    ...(part.type === 'tool-call'
      ? {
          toolCallId: part.toolCallId,
          ...(part.providerMetadata === undefined ? {} : { providerMetadata: part.providerMetadata }),
        }
      : {}),
  }));
}
