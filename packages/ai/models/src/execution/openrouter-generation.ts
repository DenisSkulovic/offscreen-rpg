// Authenticated OpenRouter generation metadata lookup (read-only GET; bounded retries).

import { validateUsdDecimalLexeme } from './usd-decimal.js';

export const OPENROUTER_GENERATION_ENDPOINT =
  'https://openrouter.ai/api/v1/generation' as const;

const MAX_RESPONSE_BYTES = 64 * 1024;
const LOOKUP_TIMEOUT_MS = 5_000;
const MAX_LOOKUP_SEQUENCE_MS = 15_000;
const RETRY_BACKOFF_MS = [250, 500, 1000, 2000, 4000] as const;

/**
 * OpenRouter route `providerId` slugs versus generation metadata `provider_name` values
 * verified on this account (no fuzzy or alias matching).
 */
const VERIFIED_OPENROUTER_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
};

/** Terminal supplier completion reasons accepted for operational finality (non-exhaustive, explicit). */
export const RECOGNIZED_OPENROUTER_TERMINAL_FINISH_REASONS = [
  'stop',
  'length',
  'tool_calls',
  'content_filter',
  'function_call',
] as const;
export type RecognizedOpenRouterTerminalFinishReason =
  (typeof RECOGNIZED_OPENROUTER_TERMINAL_FINISH_REASONS)[number];

const TERMINAL_FINISH_REASONS: ReadonlySet<string> = new Set(
  RECOGNIZED_OPENROUTER_TERMINAL_FINISH_REASONS,
);

const AFFIRMATIVE_IDENTITY_MISMATCH = new Set([
  'identity-mismatch',
  'model-mismatch',
  'provider-mismatch',
]);

const NON_RETRYABLE_LOOKUP = new Set([
  'byok',
  'invalid-total-cost',
  'malformed-total-cost',
  'cancelled',
  'lookup-cancelled',
  'malformed-json',
  'malformed-envelope',
  'response-size',
]);

const INCOMPLETE_METADATA_RETRYABLE = new Set([
  'missing-total-cost',
  'missing-data',
  'missing-token-counts',
  'nonterminal-finish-reason',
  'missing-cancelled-flag',
  'empty-body',
]);

/** Whether supplier metadata names the provider selected on the pinned route. */
export function openRouterMetadataProviderMatchesRoute(
  selectedProviderId: string,
  metadataProviderName: string,
): boolean {
  const verified = VERIFIED_OPENROUTER_PROVIDER_NAMES[selectedProviderId];
  if (verified !== undefined) {
    return metadataProviderName === verified;
  }
  return metadataProviderName === selectedProviderId;
}

export type OpenRouterGenerationLookupConfig = {
  readonly apiKey: string;
  /** Injectable for provider-free tests; production uses global `fetch`. */
  readonly fetch?: typeof fetch;
};

export type OpenRouterGenerationExpectation = {
  readonly generationId: string;
  readonly modelId: string;
  readonly providerId: string;
};

export type NativeTokenCounts = {
  readonly prompt: number;
  readonly completion: number;
};

export type OpenRouterGenerationReceipt =
  | {
      readonly kind: 'ok';
      readonly generationId: string;
      readonly model: string;
      readonly providerName: string;
      readonly totalCostLexeme: string;
      readonly cancelled: false;
      readonly finishReason: RecognizedOpenRouterTerminalFinishReason;
      readonly tokens: NativeTokenCounts;
      readonly operationalFinality: 'qualified';
      readonly diagnostic?: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: 'unresolved';
      readonly reason: string;
      readonly diagnostic?: Readonly<Record<string, string>>;
    };

export type OpenRouterGenerationLookupInput =
  OpenRouterGenerationExpectation & {
    /** Absolute wall-clock deadline in milliseconds. */
    readonly deadlineAtMs: number;
    readonly signal?: AbortSignal;
  };

function generationUrl(generationId: string): string {
  const url = new URL(OPENROUTER_GENERATION_ENDPOINT);
  url.searchParams.set('id', generationId);
  return url.href;
}

function safeNonnegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

/** Preserves the original JSON text of `total_cost` via the Node reviver context. */
export function parseOpenRouterGenerationBody(text: string): unknown {
  return JSON.parse(
    text,
    function jsonReviver(
      this: unknown,
      key: string,
      value: unknown,
      context?: { source?: unknown },
    ) {
      if (
        key === 'total_cost' &&
        context !== undefined &&
        typeof context.source === 'string'
      ) {
        return { lexeme: context.source };
      }
      return value;
    },
  );
}

function extractTotalCostLexeme(
  data: Record<string, unknown>,
): string | 'missing' {
  const wrapped = data['total_cost'];
  if (wrapped === undefined || wrapped === null) {
    return 'missing';
  }
  if (
    typeof wrapped === 'object' &&
    wrapped !== null &&
    'lexeme' in wrapped &&
    typeof (wrapped as { lexeme: unknown }).lexeme === 'string'
  ) {
    return (wrapped as { lexeme: string }).lexeme;
  }
  return 'malformed';
}

function unresolved(
  reason: string,
  diagnostic?: Readonly<Record<string, string>>,
): OpenRouterGenerationReceipt {
  return diagnostic === undefined
    ? { kind: 'unresolved', reason }
    : { kind: 'unresolved', reason, diagnostic };
}

function isRetryableLookupFailure(reason: string): boolean {
  if (
    NON_RETRYABLE_LOOKUP.has(reason) ||
    AFFIRMATIVE_IDENTITY_MISMATCH.has(reason)
  ) {
    return false;
  }
  if (reason === 'deadline-elapsed') {
    return false;
  }
  if (
    reason === 'transport-error' ||
    reason === 'timeout' ||
    reason === 'read-error'
  ) {
    return true;
  }
  if (INCOMPLETE_METADATA_RETRYABLE.has(reason)) {
    return true;
  }
  if (reason.startsWith('http-')) {
    const status = Number(reason.slice(5));
    if (status === 401 || status === 403) {
      return false;
    }
    if (status === 404 || status === 408 || status === 429) {
      return true;
    }
    return status >= 500 && status < 600;
  }
  return false;
}

function withLookupTrace(
  receipt: OpenRouterGenerationReceipt,
  attemptCount: number,
  startedAtMs: number,
): OpenRouterGenerationReceipt {
  const trace = {
    lookupAttempts: String(attemptCount),
    lookupElapsedMs: String(Math.max(0, Date.now() - startedAtMs)),
  };
  if (receipt.kind === 'ok') {
    return {
      ...receipt,
      diagnostic: {
        ...receipt.diagnostic,
        ...trace,
        boundedReason: 'qualified',
      },
    };
  }
  return {
    ...receipt,
    diagnostic: {
      ...receipt.diagnostic,
      ...trace,
      boundedReason: receipt.reason,
    },
  };
}

async function delayBeforeRetry(
  ms: number,
  signal: AbortSignal | undefined,
  sequenceDeadlineMs: number,
): Promise<'ok' | 'aborted' | 'deadline'> {
  if (ms <= 0) {
    return 'ok';
  }
  if (Date.now() >= sequenceDeadlineMs) {
    return 'deadline';
  }
  return new Promise((resolve) => {
    const remaining = sequenceDeadlineMs - Date.now();
    const waitMs = Math.min(ms, remaining);
    if (waitMs <= 0) {
      resolve('deadline');
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve(Date.now() >= sequenceDeadlineMs ? 'deadline' : 'ok');
    }, waitMs);
    const onAbort = () => {
      cleanup();
      resolve('aborted');
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    if (signal?.aborted) {
      cleanup();
      resolve('aborted');
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * One strict metadata GET with the existing single-response validation. No generation POST.
 */
async function lookupOpenRouterGenerationOnce(
  config: OpenRouterGenerationLookupConfig,
  input: OpenRouterGenerationLookupInput,
): Promise<OpenRouterGenerationReceipt> {
  const fetchImpl = config.fetch ?? fetch;
  const remaining = input.deadlineAtMs - Date.now();
  if (remaining <= 0) {
    return unresolved('deadline-elapsed');
  }
  const timeoutMs = Math.min(LOOKUP_TIMEOUT_MS, remaining);
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal =
    input.signal === undefined
      ? timeout
      : AbortSignal.any([input.signal, timeout]);

  let response: Response;
  try {
    response = await fetchImpl(generationUrl(input.generationId), {
      method: 'GET',
      headers: { authorization: `Bearer ${config.apiKey}` },
      redirect: 'error',
      signal,
    });
  } catch {
    if (input.signal?.aborted) {
      return unresolved('lookup-cancelled');
    }
    if (signal.aborted) {
      return unresolved('timeout');
    }
    return unresolved('transport-error');
  }

  if (!response.ok) {
    return unresolved(`http-${response.status}`);
  }

  if (response.body === null) {
    return unresolved('empty-body');
  }

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        break;
      }
      received += next.value.byteLength;
      if (received > MAX_RESPONSE_BYTES) {
        return unresolved('response-size');
      }
      parts.push(next.value);
    }
  } catch {
    if (input.signal?.aborted) {
      return unresolved('lookup-cancelled');
    }
    if (signal.aborted) {
      return unresolved('timeout');
    }
    return unresolved('read-error');
  }

  const body = Buffer.concat(parts).toString('utf8');
  let parsed: unknown;
  try {
    parsed = parseOpenRouterGenerationBody(body);
  } catch {
    return unresolved('malformed-json');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return unresolved('malformed-envelope');
  }
  const envelope = parsed as Record<string, unknown>;
  const data = envelope['data'];
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return unresolved('missing-data');
  }
  const row = data as Record<string, unknown>;

  const id = row['id'];
  if (typeof id !== 'string' || id !== input.generationId) {
    return unresolved('identity-mismatch', {
      expectedId: input.generationId,
      ...(typeof id === 'string' ? { returnedId: id } : {}),
    });
  }

  const model = row['model'];
  if (typeof model !== 'string' || model !== input.modelId) {
    return unresolved('model-mismatch', {
      expectedModel: input.modelId,
      ...(typeof model === 'string' ? { returnedModel: model } : {}),
    });
  }

  const providerName = row['provider_name'];
  if (
    typeof providerName !== 'string' ||
    !openRouterMetadataProviderMatchesRoute(input.providerId, providerName)
  ) {
    return unresolved('provider-mismatch', {
      expectedProvider: input.providerId,
      ...(typeof providerName === 'string'
        ? { returnedProvider: providerName }
        : {}),
    });
  }

  if (row['is_byok'] !== false) {
    return unresolved('byok');
  }

  const costLexeme = extractTotalCostLexeme(row);
  if (costLexeme === 'missing') {
    return unresolved('missing-total-cost');
  }
  if (costLexeme === 'malformed') {
    return unresolved('malformed-total-cost');
  }
  try {
    validateUsdDecimalLexeme(costLexeme);
  } catch {
    return unresolved('invalid-total-cost');
  }

  if (row['cancelled'] !== false) {
    return unresolved(
      row['cancelled'] === true ? 'cancelled' : 'missing-cancelled-flag',
    );
  }

  const finishReason = row['finish_reason'];
  if (
    typeof finishReason !== 'string' ||
    !TERMINAL_FINISH_REASONS.has(finishReason)
  ) {
    return unresolved('nonterminal-finish-reason', {
      ...(typeof finishReason === 'string' ? { finishReason } : {}),
    });
  }

  const prompt = row['native_tokens_prompt'];
  const completion = row['native_tokens_completion'];
  const promptCount = safeNonnegativeInt(prompt);
  const completionCount = safeNonnegativeInt(completion);
  if (promptCount === undefined || completionCount === undefined) {
    return unresolved('missing-token-counts');
  }

  return {
    kind: 'ok',
    generationId: id,
    model,
    providerName,
    totalCostLexeme: costLexeme,
    cancelled: false,
    finishReason: finishReason as RecognizedOpenRouterTerminalFinishReason,
    tokens: { prompt: promptCount, completion: completionCount },
    operationalFinality: 'qualified',
  };
}

/**
 * Bounded metadata lookup outside any finance transaction. Retries transient misses only.
 */
export async function lookupOpenRouterGeneration(
  config: OpenRouterGenerationLookupConfig,
  input: OpenRouterGenerationLookupInput,
): Promise<OpenRouterGenerationReceipt> {
  const startedAtMs = Date.now();
  const sequenceDeadlineMs = Math.min(
    input.deadlineAtMs,
    startedAtMs + MAX_LOOKUP_SEQUENCE_MS,
  );
  let attemptCount = 0;
  let last: OpenRouterGenerationReceipt = unresolved('deadline-elapsed');

  for (let index = 0; index <= RETRY_BACKOFF_MS.length; index += 1) {
    if (input.signal?.aborted) {
      return withLookupTrace(
        unresolved('lookup-cancelled'),
        attemptCount,
        startedAtMs,
      );
    }
    if (index > 0) {
      const wait = await delayBeforeRetry(
        RETRY_BACKOFF_MS[index - 1]!,
        input.signal,
        sequenceDeadlineMs,
      );
      if (wait === 'aborted') {
        return withLookupTrace(
          unresolved('lookup-cancelled'),
          attemptCount,
          startedAtMs,
        );
      }
      if (wait === 'deadline') {
        return withLookupTrace(
          unresolved('deadline-elapsed'),
          attemptCount,
          startedAtMs,
        );
      }
    }
    if (Date.now() >= sequenceDeadlineMs) {
      return withLookupTrace(
        unresolved('deadline-elapsed'),
        attemptCount,
        startedAtMs,
      );
    }

    attemptCount += 1;
    last = await lookupOpenRouterGenerationOnce(config, {
      ...input,
      deadlineAtMs: sequenceDeadlineMs,
    });
    if (last.kind === 'ok') {
      return withLookupTrace(last, attemptCount, startedAtMs);
    }
    if (!isRetryableLookupFailure(last.reason)) {
      return withLookupTrace(last, attemptCount, startedAtMs);
    }
  }

  return withLookupTrace(last, attemptCount, startedAtMs);
}
