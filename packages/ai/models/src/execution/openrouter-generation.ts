// The supplier's record of one OpenRouter generation (CONTRACT, Supplier evidence): a read-only GET, read again on a
// transient miss within its bounds, and qualified only when it matches the expected generation, model and provider.
// The cost is kept as the exact text the supplier wrote, never through a floating-point number.
import { validateUsdDecimalLexeme } from './usd-decimal.js';

/** Bounds of one read sequence (MOD-31). */
const RECORD_BYTES = 64 * 1024;
const REQUEST_MS = 5_000;
const SEQUENCE_MS = 15_000;
const BACKOFF_MS = [250, 500, 1_000, 2_000, 4_000] as const;

/** Legacy endpoint, for `lookupOpenRouterGeneration` only; `invoke` reads through its transport. */
const OPENROUTER_GENERATION_ENDPOINT =
  'https://openrouter.ai/api/v1/generation';

/** Route provider slugs whose record names differ, verified on this account; no fuzzy or alias matching. */
const VERIFIED_PROVIDER_NAMES: Readonly<Record<string, string>> = {
  openai: 'OpenAI',
};

const TERMINAL_FINISH_REASONS = [
  'stop',
  'length',
  'tool_calls',
  'content_filter',
  'function_call',
] as const;
type TerminalFinishReason = (typeof TERMINAL_FINISH_REASONS)[number];

/** Reasons worth reading again (MOD-24): the record may not be complete yet, or the read itself failed. */
const RETRYABLE = new Set([
  'transport-error',
  'timeout',
  'empty-body',
  'missing-data',
  'missing-total-cost',
  'missing-token-counts',
  'missing-cancelled-flag',
  'nonterminal-finish-reason',
  'http-404',
  'http-408',
  'http-429',
]);
const retryable = (reason: string): boolean =>
  RETRYABLE.has(reason) || /^http-5\d\d$/.test(reason);

export interface OpenRouterGenerationLookupConfig {
  readonly apiKey: string;
  /** Injectable for provider-free tests; production uses global `fetch`. */
  readonly fetch?: typeof fetch;
}

export type OpenRouterGenerationReceipt =
  | {
      readonly kind: 'ok';
      readonly generationId: string;
      readonly model: string;
      readonly providerName: string;
      readonly totalCostLexeme: string;
      readonly cancelled: false;
      readonly finishReason: TerminalFinishReason;
      readonly tokens: { readonly prompt: number; readonly completion: number };
      readonly operationalFinality: 'qualified';
      readonly diagnostic?: Readonly<Record<string, string>>;
    }
  | {
      readonly kind: 'unresolved';
      readonly reason: string;
      readonly diagnostic?: Readonly<Record<string, string>>;
    };

export interface OpenRouterGenerationLookupInput {
  readonly generationId: string;
  readonly modelId: string;
  readonly providerId: string;
  /** Absolute wall-clock deadline in milliseconds. */
  readonly deadlineAtMs: number;
  readonly signal?: AbortSignal;
}

/** Reads the record of one generation; undefined when there is no provider to ask. */
export type GenerationRead = (
  generationId: string,
  signal: AbortSignal,
) => Promise<Response> | undefined;

type Receipt = OpenRouterGenerationReceipt;
type Row = Readonly<Record<string, unknown>>;

const unresolved = (
  reason: string,
  diagnostic?: Readonly<Record<string, string>>,
): Receipt =>
  diagnostic === undefined
    ? { kind: 'unresolved', reason }
    : { kind: 'unresolved', reason, diagnostic };

/** Legacy entry for Story Play's own lookup: the same read over the global `fetch`, until it calls `invoke`. */
export function lookupOpenRouterGeneration(
  config: OpenRouterGenerationLookupConfig,
  input: OpenRouterGenerationLookupInput,
): Promise<Receipt> {
  const fetchImpl = config.fetch ?? fetch;
  return readGenerationRecord((generationId, signal) => {
    const url = new URL(OPENROUTER_GENERATION_ENDPOINT);
    url.searchParams.set('id', generationId);
    return fetchImpl(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${config.apiKey}` },
      redirect: 'error',
      signal,
    });
  }, input);
}

/** Bounded read of the supplier's record, outside any finance transaction. Reads again on a transient miss only. */
export async function readGenerationRecord(
  read: GenerationRead,
  input: OpenRouterGenerationLookupInput,
): Promise<Receipt> {
  const startedAt = Date.now();
  const deadline = Math.min(input.deadlineAtMs, startedAt + SEQUENCE_MS);
  let attempts = 0;
  let last = unresolved('deadline-elapsed');
  for (const backoff of [0, ...BACKOFF_MS]) {
    const waited = await pause(backoff, deadline, input.signal);
    if (waited !== 'ok') {
      last = unresolved(waited);
      break;
    }
    attempts += 1;
    last = await readOnce(read, input, deadline);
    if (last.kind === 'ok' || !retryable(last.reason)) {
      break;
    }
  }
  const trace = {
    lookupAttempts: String(attempts),
    lookupElapsedMs: String(Math.max(0, Date.now() - startedAt)),
    boundedReason: last.kind === 'ok' ? 'qualified' : last.reason,
  };
  return { ...last, diagnostic: { ...last.diagnostic, ...trace } };
}

/** Waits `ms`, unless the caller aborts first or the deadline would pass during the wait. */
function pause(
  ms: number,
  deadline: number,
  signal: AbortSignal | undefined,
): Promise<'ok' | 'lookup-cancelled' | 'deadline-elapsed'> {
  if (signal?.aborted) {
    return Promise.resolve('lookup-cancelled');
  }
  if (Date.now() + ms >= deadline) {
    return Promise.resolve('deadline-elapsed');
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve('lookup-cancelled');
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve('ok');
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** One GET of the record, bounded by the per-request bound and the record bound. */
async function readOnce(
  read: GenerationRead,
  input: OpenRouterGenerationLookupInput,
  deadline: number,
): Promise<Receipt> {
  const timeout = AbortSignal.timeout(
    Math.min(REQUEST_MS, deadline - Date.now()),
  );
  const signal = input.signal
    ? AbortSignal.any([input.signal, timeout])
    : timeout;
  let body: string | Receipt;
  try {
    const pending = read(input.generationId, signal);
    if (pending === undefined) {
      return unresolved('lookup-unavailable');
    }
    body = await boundedText(await pending);
  } catch {
    if (input.signal?.aborted) {
      return unresolved('lookup-cancelled');
    }
    return unresolved(signal.aborted ? 'timeout' : 'transport-error');
  }
  return typeof body === 'string' ? qualify(body, input) : body;
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** The response text, or why it is not read: an HTTP failure, an empty or oversized body, or invalid UTF-8. */
async function boundedText(response: Response): Promise<string | Receipt> {
  if (!response.ok) {
    return unresolved(`http-${String(response.status)}`);
  }
  if (response.body === null) {
    return unresolved('empty-body');
  }
  const parts: Uint8Array[] = [];
  let received = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    received += chunk.byteLength;
    if (received > RECORD_BYTES) {
      return unresolved('response-size');
    }
    parts.push(chunk);
  }
  try {
    return utf8.decode(Buffer.concat(parts));
  } catch {
    return unresolved('malformed-json');
  }
}

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function qualify(
  text: string,
  input: OpenRouterGenerationLookupInput,
): Receipt {
  let parsed: unknown;
  try {
    // The reviver's source context keeps the exact text of `total_cost`.
    parsed = JSON.parse(text, (key, value, context?: { source?: unknown }) =>
      key === 'total_cost' && typeof context?.source === 'string'
        ? { lexeme: context.source }
        : (value as unknown),
    );
  } catch {
    return unresolved('malformed-json');
  }
  if (!isRow(parsed)) {
    return unresolved('malformed-envelope');
  }
  const row = parsed.data;
  if (!isRow(row)) {
    return unresolved('missing-data');
  }
  return identityProblem(row, input) ?? factsOf(row, input);
}

/** A record for another generation, model or provider is an affirmative mismatch (MOD-22), never read again. */
function identityProblem(
  row: Row,
  input: OpenRouterGenerationLookupInput,
): Receipt | undefined {
  const provider =
    VERIFIED_PROVIDER_NAMES[input.providerId] ?? input.providerId;
  const expected: readonly [string, string, string][] = [
    ['identity', 'id', input.generationId],
    ['model', 'model', input.modelId],
    ['provider', 'provider_name', provider],
  ];
  const mismatch = expected.find(([, key, value]) => row[key] !== value);
  if (mismatch === undefined) {
    return undefined;
  }
  const [what, key, value] = mismatch;
  const returned = row[key];
  return unresolved(`${what}-mismatch`, {
    expected: value,
    ...(typeof returned === 'string' ? { returned } : {}),
  });
}

const lexemeOf = (row: Row): string | undefined => {
  const cost = row.total_cost;
  return isRow(cost) && typeof cost.lexeme === 'string'
    ? cost.lexeme
    : undefined;
};
const finishOf = (row: Row): TerminalFinishReason | undefined =>
  TERMINAL_FINISH_REASONS.find((reason) => reason === row.finish_reason);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const validLexeme = (lexeme: string | undefined): boolean => {
  try {
    return lexeme !== undefined && validateUsdDecimalLexeme(lexeme) === lexeme;
  } catch {
    return false;
  }
};

/** The record's facts must be complete and final before a charge is known, checked in this order. */
const FACT_CHECKS: readonly (readonly [string, (row: Row) => boolean])[] = [
  ['byok', (row) => row.is_byok !== false],
  ['missing-total-cost', (row) => row.total_cost == null],
  ['malformed-total-cost', (row) => lexemeOf(row) === undefined],
  ['invalid-total-cost', (row) => !validLexeme(lexemeOf(row))],
  ['cancelled', (row) => row.cancelled === true],
  ['missing-cancelled-flag', (row) => row.cancelled !== false],
  ['nonterminal-finish-reason', (row) => finishOf(row) === undefined],
  [
    'missing-token-counts',
    (row) =>
      !isCount(row.native_tokens_prompt) ||
      !isCount(row.native_tokens_completion),
  ],
];

function factsOf(row: Row, input: OpenRouterGenerationLookupInput): Receipt {
  const problem = FACT_CHECKS.find(([, fails]) => fails(row));
  const lexeme = lexemeOf(row);
  const finishReason = finishOf(row);
  const { native_tokens_prompt: prompt, native_tokens_completion: completion } =
    row;
  if (
    problem !== undefined ||
    lexeme === undefined ||
    finishReason === undefined ||
    !isCount(prompt) ||
    !isCount(completion)
  ) {
    return unresolved(problem?.[0] ?? 'malformed-envelope');
  }
  return {
    kind: 'ok',
    generationId: input.generationId,
    model: input.modelId,
    providerName: String(row.provider_name),
    totalCostLexeme: lexeme,
    cancelled: false,
    finishReason,
    tokens: { prompt, completion },
    operationalFinality: 'qualified',
  };
}
