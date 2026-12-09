// LLM-D01-01 T03: the private owner loop (execute-generation) and the pre-SDK stream guard (stream-guard), driven
// through the pinned native AI SDK (generateText / experimental_streamTextLowMemory) against the real OpenRouter
// adapter over a synthetic local transport and an independent typed LanguageModelV4. Run only through
// `pnpm test:generation` (loopback-only network namespace, empty environment). No credential, provider call or
// real network path is used. Erasable TypeScript only. Process memory is sampled for information, never gated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type {
  LanguageModelV4,
  LanguageModelV4Middleware,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider';
import type { LanguageModel, OutputInterface } from 'ai';
import type {
  AttemptResult,
  FinancialDisposition,
  GenerateInput,
  GenerationClock,
  GenerationPolicy,
  GenerationPorts,
  PreviewChunk,
  SettlementResult,
} from '../../dist/execution/execute-generation.js';
import type {
  PreviewHandoff,
  PreviewHandoffOptions,
} from '../../dist/execution/preview-handoff.js';
import type {
  StreamGuard,
  StreamGuardState,
  StreamGuardCaps,
} from '../../dist/execution/stream-guard.js';

// ---- isolation guard: built-ins only, before any SDK import ------------------------------------------------
function requireOffline(): void {
  const interfaces =
    process.platform === 'linux'
      ? readFileSync('/proc/net/dev', 'utf8')
          .trimEnd()
          .split('\n')
          .slice(2)
          .map((line) => line.split(':')[0]?.trim())
      : [];
  const environmentIsEmpty = Object.keys(process.env).every(
    (key) => key === 'NODE_TEST_CONTEXT' || key === 'NODE_TEST_WORKER_ID',
  );
  if (
    process.platform !== 'linux' ||
    interfaces.length !== 1 ||
    interfaces[0] !== 'lo' ||
    !environmentIsEmpty
  ) {
    throw new Error('GENERATION_OFFLINE_REQUIRED');
  }
}
requireOffline();

let unexpectedNetworkAttempts = 0;
const globalFetchSentinel = ((): never => {
  unexpectedNetworkAttempts += 1;
  throw new Error('UNEXPECTED_NETWORK');
}) as unknown as typeof fetch;
globalThis.fetch = globalFetchSentinel;

const { createOpenRouter } = await import('@openrouter/ai-sdk-provider');
const {
  generateText,
  experimental_streamTextLowMemory: streamLow,
  Output,
  isStepCount,
  wrapLanguageModel,
  NoObjectGeneratedError,
  APICallError,
} = await import('ai');
const { z } = await import('zod');
const { executeGeneration } =
  await import('../../dist/execution/execute-generation.js');
const { createStreamGuard } =
  await import('../../dist/execution/stream-guard.js');
const { createPreviewHandoff } =
  await import('../../dist/execution/preview-handoff.js');

const MODEL = 'openai/gpt-4o-mini';
const BASE = 'https://openrouter.ai/api/v1';
const ROUTING = {
  only: ['openai'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny' as const,
  zdr: true,
};
const USAGE = {
  prompt_tokens: 4,
  completion_tokens: 3,
  total_tokens: 7,
  cost: 0.000123,
};

// Selected offline qualification profile (owner decision, LLM-D01-01 R01): N 8,192 events, T 16,384 UTF-16 code
// units, M 512 KiB metadata, B 2 MiB raw body. The real adapter emits about three SDK events per upstream chunk and
// SSE framing adds raw overhead, so the original M/B did not fit 8,192 units in 4- or 16-unit events.
const SELECTED_PROFILE: StreamGuardCaps = {
  events: 8192,
  textUnits: 16384,
  metadataBytes: 512 * 1024,
  rawBytes: 2 * 1024 * 1024,
};
// The ORIGINAL restrictive M/B, kept only as a named negative regression witness (intentional cap refusals).
const RESTRICTIVE_PROFILE: StreamGuardCaps = {
  ...SELECTED_PROFILE,
  metadataBytes: 64 * 1024,
  rawBytes: 256 * 1024,
};
const CAPS = SELECTED_PROFILE;
const CLEANUP_MS = 2000;
const DRAIN_MS = 1000;
const CHUNK_MS = 1000;
const TOTAL_MS = 10_000;

// ---- small synchronization primitives (independent barriers) ----------------------------------------------
type Barrier = {
  readonly promise: Promise<void>;
  resolve(): void;
  readonly done: () => boolean;
};
function barrier(): Barrier {
  let resolve!: () => void;
  let settled = false;
  const promise = new Promise<void>((r) => {
    resolve = () => {
      settled = true;
      r();
    };
  });
  return { promise, resolve, done: () => settled };
}
const never = (): Promise<void> => new Promise<void>(() => undefined);
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(
  predicate: () => boolean,
  what: string,
  ms = 4000,
): Promise<void> {
  const start = performance.now();
  while (!predicate()) {
    if (performance.now() - start > ms) {
      throw new Error(`timeout: ${what}`);
    }
    await sleep(5);
  }
}

// ---- logical clock/policy/ports ----------------------------------------------------------------------------
const clock: GenerationClock = {
  wallNow: () => Date.now(),
  monoNow: () => performance.now(),
  sleep: (ms, signal) =>
    new Promise<boolean>((resolve) => {
      if (signal.aborted) {
        return resolve(false);
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve(true);
      }, ms);
      const onAbort = (): void => {
        clearTimeout(timer);
        resolve(false);
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }),
};

function policy(over: Partial<GenerationPolicy> = {}): GenerationPolicy {
  return {
    deadlineAt: Date.now() + TOTAL_MS,
    marginMs: 100,
    attemptCapMs: 9000,
    maxLogicalAttempts: 3,
    maxPhysicalOrdinals: 3,
    quantityCeiling: 1_000_000,
    quantityPerAttempt: 1000,
    backoffBaseMs: 5,
    backoffMaxMs: 20,
    maxRetryAfterMs: 50,
    cleanupMs: CLEANUP_MS,
    maxPreviewCount: CAPS.events,
    maxPreviewBytes: 256 * 1024,
    ...over,
  };
}

const COMPATIBLE: FinancialDisposition = {
  kind: 'settled-compatible',
  acknowledged: true,
};
function defaultSettle(result: AttemptResult<unknown>): SettlementResult {
  return result.kind === 'transient'
    ? { kind: 'not-sent', acknowledged: true }
    : COMPATIBLE;
}

const previewTo = (
  publish: (chunk: PreviewChunk<unknown>) => Promise<void | boolean>,
  extra: Partial<PreviewHandoffOptions<PreviewChunk<unknown>>> = {},
): PreviewHandoff<PreviewChunk<unknown>> =>
  createPreviewHandoff({
    maxChunks: 100_000,
    maxBytes: 64 * 1024 * 1024,
    drainMs: 1000,
    sleep: (ms, signal) => clock.sleep(ms, signal),
    publish,
    ...extra,
  });

type CallLog = {
  reserve: number;
  authorize: number;
  generate: number;
  settle: number;
  close: string[];
  previews: PreviewChunk<unknown>[];
};
function makePorts(
  generateOne: (
    input: GenerateInput<unknown>,
  ) => Promise<AttemptResult<unknown>>,
  extra: Partial<GenerationPorts<unknown, unknown>> = {},
) {
  const log: CallLog = {
    reserve: 0,
    authorize: 0,
    generate: 0,
    settle: 0,
    close: [],
    previews: [],
  };
  const ports: GenerationPorts<unknown, unknown> = {
    clock,
    random: () => 0.5,
    openTask: async () => ({ kind: 'opened', operationId: 'op-1' }),
    reserveAttempt: async () => {
      log.reserve += 1;
      return 'reserved';
    },
    authorizeDispatch: async () => {
      log.authorize += 1;
      return 'authorized';
    },
    generateOne: async (input) => {
      log.generate += 1;
      return generateOne(input);
    },
    settleAttempt: async (_attempt, result) => {
      log.settle += 1;
      return defaultSettle(result);
    },
    closeTask: async (reason) => {
      log.close.push(reason);
      return 'closed';
    },
    preview: previewTo(async (chunk) => {
      log.previews.push(chunk);
    }),
    ...extra,
  };
  return { ports, log };
}
const drive = (
  ports: GenerationPorts<unknown, unknown>,
  over: Partial<GenerationPolicy> = {},
  signal: AbortSignal = new AbortController().signal,
) => executeGeneration('task-1', policy(over), ports, signal);

// ---- OpenRouter transport fixture (local, no network) ----------------------------------------------------------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type Step = (request: Request) => Response | Promise<Response>;
const encoder = new TextEncoder();

type Wire = {
  model: LanguageModelV4;
  posts: () => number;
  /** Raw body bytes forwarded to the guard's cap-B counter by the fetch wrapper. */
  setByteSink(sink: (bytes: number) => void): void;
  rawBytes: () => number;
};
function openRouter(steps: Step[]): Wire {
  const queue = [...steps];
  let posts = 0;
  let sink: (bytes: number) => void = () => undefined;
  let rawBytes = 0;
  const transport: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    assert.ok(text.length <= 16 * 1024, 'fixture request body bound');
    assert.equal(request.method, 'POST');
    posts += 1;
    const next = queue.shift();
    if (!next) {
      throw new Error('UNEXPECTED_FIXTURE_CALL');
    }
    const response = await next(request);
    if (response.body === null) {
      return response;
    }
    // The transport counts raw body bytes before any SDK decoding (cap B).
    const upstream = response.body.getReader();
    const counted = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          const next = await upstream.read();
          if (next.done) {
            return controller.close();
          }
          rawBytes += next.value.byteLength;
          sink(next.value.byteLength);
          controller.enqueue(next.value);
        },
        cancel: (reason) => upstream.cancel(reason),
      },
      { highWaterMark: 0 },
    );
    return new Response(counted, {
      status: response.status,
      headers: response.headers,
    });
  };
  const provider = createOpenRouter({
    apiKey: 'fixture-only-not-a-real-key',
    baseURL: BASE,
    compatibility: 'strict',
    fetch: transport,
  });
  return {
    model: provider.chat(MODEL, {
      provider: ROUTING,
      usage: { include: true },
    }),
    posts: () => posts,
    setByteSink: (s) => {
      sink = s;
    },
    rawBytes: () => rawBytes,
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const completion = (
  content: string | null,
  finish = 'stop',
  extra: Json = {},
) =>
  jsonResponse({
    id: 'fixture-gen-1',
    object: 'chat.completion',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content, ...extra },
        finish_reason: finish,
        logprobs: null,
      },
    ],
    usage: USAGE,
  });
const chunk = (delta: Json, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: 'fixture-gen-1',
    object: 'chat.completion.chunk',
    created: 1711115037,
    model: MODEL,
    provider: 'OpenAI',
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
const usageChunk = `data: ${JSON.stringify({
  id: 'fixture-gen-1',
  object: 'chat.completion.chunk',
  created: 1711115037,
  model: MODEL,
  provider: 'OpenAI',
  choices: [],
  usage: USAGE,
})}\n\n`;
const textFrames = (pieces: string[], finish: string | null = 'stop') => [
  chunk({ role: 'assistant', content: '' }),
  ...pieces.map((piece) => chunk({ content: piece })),
  ...(finish === null
    ? []
    : [chunk({}, finish), usageChunk, 'data: [DONE]\n\n']),
];

/** A frame is literal SSE text or an awaited gate that yields text (or ends the stream when it yields undefined). */
type Frame = string | (() => Promise<string | undefined>);
type BodyTrack = {
  pulls: number;
  cancelled: Barrier;
  cancelReason: unknown;
};
function bodyTrack(): BodyTrack {
  return { pulls: 0, cancelled: barrier(), cancelReason: undefined };
}
function sse(frames: Frame[], track: BodyTrack): Response {
  let index = 0;
  return new Response(
    new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          track.pulls += 1;
          const frame = frames[index++];
          if (frame === undefined) {
            return controller.close();
          }
          const text = typeof frame === 'string' ? frame : await frame();
          if (text === undefined) {
            return controller.close();
          }
          controller.enqueue(encoder.encode(text));
        },
        cancel(reason) {
          track.cancelReason = reason;
          track.cancelled.resolve();
        },
      },
      { highWaterMark: 0 },
    ),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
}
const totalBytes = (frames: string[]) =>
  frames.reduce((sum, frame) => sum + encoder.encode(frame).byteLength, 0);

// ---- independent typed LanguageModelV4 (non-HTTP) --------------------------------------------------------------
const V4_USAGE = {
  inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 3, text: 3, reasoning: 0 },
};
type Item = LanguageModelV4StreamPart | { readonly gate: Promise<void> };
type SourceTrack = {
  reads: number;
  cancels: number;
  /** Resolved when the source acknowledged cancel. */
  cancelAck: Barrier;
  /** When set, cancel stays pending until released (delayed or never acknowledged). */
  cancelHold?: Barrier;
};
function sourceTrack(hold?: Barrier): SourceTrack {
  return {
    reads: 0,
    cancels: 0,
    cancelAck: barrier(),
    ...(hold === undefined ? {} : { cancelHold: hold }),
  };
}
function v4Parts(
  deltas: string[],
  finish: 'stop' | 'length' = 'stop',
  withTerminal = true,
): LanguageModelV4StreamPart[] {
  return [
    { type: 'stream-start', warnings: [] },
    { type: 'text-start', id: 't1' },
    ...deltas.map((delta): LanguageModelV4StreamPart => ({
      type: 'text-delta',
      id: 't1',
      delta,
    })),
    ...(withTerminal
      ? ([
          { type: 'text-end', id: 't1' },
          {
            type: 'finish',
            finishReason: { unified: finish, raw: finish },
            usage: V4_USAGE,
          },
        ] satisfies LanguageModelV4StreamPart[])
      : []),
  ];
}
function v4Source(items: Item[], track: SourceTrack) {
  let index = 0;
  return new ReadableStream<LanguageModelV4StreamPart>(
    {
      async pull(controller) {
        track.reads += 1;
        for (;;) {
          const item = items[index++];
          if (item === undefined) {
            return controller.close();
          }
          if ('gate' in item) {
            await item.gate;
            continue;
          }
          controller.enqueue(item);
          return;
        }
      },
      async cancel() {
        track.cancels += 1;
        if (track.cancelHold !== undefined) {
          await track.cancelHold.promise;
        }
        track.cancelAck.resolve();
      },
    },
    { highWaterMark: 0 },
  );
}
function v4Model(options: {
  provider?: string;
  modelId?: string;
  items?: Item[];
  track?: SourceTrack;
  setup?: Barrier;
  generateText?: string;
  generateFinish?: 'stop' | 'length' | 'tool-calls';
}) {
  const track = options.track ?? sourceTrack();
  const counts = { doGenerate: 0, doStream: 0 };
  const model: LanguageModelV4 = {
    specificationVersion: 'v4',
    provider: options.provider ?? 'fixture-native',
    modelId: options.modelId ?? 'fixture-v4',
    supportedUrls: {},
    async doGenerate() {
      counts.doGenerate += 1;
      const finish = options.generateFinish ?? 'stop';
      return {
        content: [{ type: 'text', text: options.generateText ?? 'v4 answer' }],
        finishReason: { unified: finish, raw: finish },
        usage: V4_USAGE,
        warnings: [],
      };
    },
    async doStream() {
      counts.doStream += 1;
      if (options.setup !== undefined) {
        await options.setup.promise;
      }
      return { stream: v4Source(options.items ?? v4Parts(['ok']), track) };
    },
  };
  return { model, counts, track };
}

/** Counts native invocations beneath the guard, independent of local POSTs. */
function counted(model: LanguageModelV4) {
  const counts = { doGenerate: 0, doStream: 0 };
  const middleware: LanguageModelV4Middleware = {
    specificationVersion: 'v4',
    wrapGenerate: async ({ doGenerate }) => {
      counts.doGenerate += 1;
      return doGenerate();
    },
    wrapStream: async ({ doStream }) => {
      counts.doStream += 1;
      return doStream();
    },
  };
  return { model: wrapLanguageModel({ model, middleware }), counts };
}

// ---- native outputs ------------------------------------------------------------------------------------------------
const TreeSchema = z.strictObject({ name: z.string().min(1).max(64) });
const outputs = {
  text: () => Output.text(),
  object: () => Output.object({ schema: TreeSchema }),
  array: () => Output.array({ element: TreeSchema }),
  choice: () => Output.choice({ options: ['oak', 'pine'] }),
};

// ---- complete attempt (generateText) ---------------------------------------------------------------------------------
async function completeAttempt(
  model: LanguageModel,
  output: OutputInterface,
  input: GenerateInput<unknown>,
): Promise<AttemptResult<unknown>> {
  try {
    const result = await generateText({
      model,
      prompt: 'hi',
      output,
      stopWhen: isStepCount(1),
      maxRetries: 0,
      maxOutputTokens: 64,
      abortSignal: input.signal,
    });
    const quantity = result.usage.totalTokens ?? 0;
    if (result.finishReason !== 'stop' || result.toolCalls.length !== 0) {
      return {
        kind: 'incomplete',
        code: `finish-${result.finishReason}`,
        cleanup: 'confirmed',
        quantity,
      };
    }
    return {
      kind: 'candidate',
      value: result.output,
      cleanup: 'confirmed',
      quantity,
    };
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error)) {
      // The raw terminal reason survives the parse error and keeps a non-normal finish non-eligible.
      return error.finishReason !== undefined && error.finishReason !== 'stop'
        ? {
            kind: 'incomplete',
            code: `finish-${error.finishReason}`,
            cleanup: 'confirmed',
            quantity: 0,
          }
        : {
            kind: 'invalid',
            code: 'schema',
            cleanup: 'confirmed',
            quantity: 0,
          };
    }
    if (APICallError.isInstance(error)) {
      return error.isRetryable
        ? { kind: 'transient', cleanup: 'confirmed', quantity: 0 }
        : {
            kind: 'failed',
            code: 'api-call',
            cleanup: 'confirmed',
            quantity: 0,
          };
    }
    return input.signal.aborted
      ? {
          kind: 'interrupted',
          code: 'aborted',
          cleanup: 'confirmed',
          quantity: 0,
        }
      : {
          kind: 'failed',
          code: 'sdk-error',
          cleanup: 'confirmed',
          quantity: 0,
        };
  }
}

// ---- streaming attempt (experimental_streamTextLowMemory) ------------------------------------------------------------
const ALLOWED_GETTERS = new Set(['fullStream', 'partialOutputStream']);
type Facts = {
  /** Every result property touched besides the one chosen projection. */
  forbidden: string[];
  projections: number;
  secondProjectionErrors: string[];
  chunkCount: number;
  chunkTypes: Record<string, number>;
  textUnitsSeen: number;
  finishChunks: { finishReason: string; rawFinishReason: string | undefined }[];
  stepEnds: number;
  stepFinish: string | undefined;
  errors: unknown[];
  aborts: number;
  stepErrors: number;
  readerCancelAcked: boolean;
  callbackKeys: string[];
};
function newFacts(): Facts {
  return {
    forbidden: [],
    projections: 0,
    secondProjectionErrors: [],
    chunkCount: 0,
    chunkTypes: {},
    textUnitsSeen: 0,
    finishChunks: [],
    stepEnds: 0,
    stepFinish: undefined,
    errors: [],
    aborts: 0,
    stepErrors: 0,
    readerCancelAcked: false,
    callbackKeys: [],
  };
}
type StreamEnv = {
  /** Native model (OpenRouter or V4) beneath the guard. */
  model: LanguageModelV4;
  mode: 'text' | 'structured';
  output: OutputInterface;
  caps: StreamGuardCaps;
  facts: Facts;
  /** Latest guard (one per attempt). */
  guard?: StreamGuard;
  wire?: Wire;
  /** Structured previews are coalesced to this many serialized units of growth. */
  coalesce?: number;
  /** Probe a second projection once the first reader is claimed. */
  probeSecondProjection?: boolean;
  totalMs?: number;
  firstChunkMs?: number;
  chunkMs?: number;
};
const isTextDelta = (
  part: unknown,
): part is { type: 'text-delta'; text: string } =>
  typeof part === 'object' &&
  part !== null &&
  'type' in part &&
  part.type === 'text-delta' &&
  'text' in part &&
  typeof part.text === 'string';

async function streamAttempt(
  env: StreamEnv,
  input: GenerateInput<unknown>,
): Promise<AttemptResult<unknown>> {
  const { facts } = env;
  const guard = createStreamGuard(env.caps);
  env.guard = guard;
  env.wire?.setByteSink((bytes) => guard.recordRawBytes(bytes));
  const guarded = wrapLanguageModel({
    model: env.model,
    middleware: guard.middleware,
  });
  type StepContext = Parameters<OutputInterface['parseCompleteOutput']>[1];
  const options = {
    model: guarded,
    prompt: 'hi',
    output: env.output,
    stopWhen: isStepCount(1),
    maxRetries: 0,
    maxOutputTokens: 64,
    abortSignal: input.signal,
    timeout: {
      totalMs: env.totalMs ?? Math.max(1, Math.floor(input.budgetMs)),
      firstChunkMs: env.firstChunkMs ?? 5000,
      chunkMs: env.chunkMs ?? CHUNK_MS,
    },
    include: { requestBody: false, requestMessages: false, rawChunks: false },
    onChunk: ({ chunk }: { chunk: { type: string } }) => {
      facts.chunkCount += 1;
      facts.chunkTypes[chunk.type] = (facts.chunkTypes[chunk.type] ?? 0) + 1;
      if (isTextDelta(chunk)) {
        facts.textUnitsSeen += chunk.text.length;
      }
      if (
        chunk.type === 'finish' &&
        'finishReason' in chunk &&
        typeof chunk.finishReason === 'string'
      ) {
        facts.finishChunks.push({
          finishReason: chunk.finishReason,
          rawFinishReason:
            'rawFinishReason' in chunk &&
            typeof chunk.rawFinishReason === 'string'
              ? chunk.rawFinishReason
              : undefined,
        });
      }
    },
    onStepEnd: (event: {
      text: string;
      finishReason: string;
      response: StepContext['response'];
      usage: StepContext['usage'];
    }) => {
      facts.stepEnds += 1;
      facts.stepFinish = event.finishReason;
    },
    onError: ({ error }: { error: unknown }) => {
      facts.errors.push(error);
    },
    onStepError: () => {
      facts.stepErrors += 1;
    },
    onAbort: () => {
      facts.aborts += 1;
    },
  };
  facts.callbackKeys = Object.keys(options);
  let context: StepContext | undefined;
  let stepText: string | undefined;
  const result = streamLow({
    ...options,
    onStepEnd: (event) => {
      options.onStepEnd(event);
      stepText = event.text;
      context = {
        response: event.response,
        usage: event.usage,
        finishReason: event.finishReason,
      };
    },
  });
  // Instrument every property access: only the chosen projection may be read.
  const proxy = new Proxy(result, {
    get(target, prop) {
      if (typeof prop === 'string' && ALLOWED_GETTERS.has(prop)) {
        return Reflect.get(target, prop, target);
      }
      facts.forbidden.push(String(prop));
      return undefined;
    },
  });
  const reader: ReadableStreamDefaultReader<unknown> =
    env.mode === 'text'
      ? proxy.fullStream.getReader()
      : proxy.partialOutputStream.getReader();
  facts.projections += 1;
  if (env.probeSecondProjection === true) {
    for (const name of ['fullStream', 'partialOutputStream'] as const) {
      try {
        void proxy[name];
        facts.secondProjectionErrors.push(`${name}: no error`);
      } catch (error) {
        facts.secondProjectionErrors.push(
          `${name}: ${error instanceof Error ? error.name : String(error)}`,
        );
      }
    }
  }

  let cancelled: Promise<void> | undefined;
  const cancelReader = (): void => {
    cancelled ??= reader.cancel().then(
      () => {
        facts.readerCancelAcked = true;
      },
      () => {
        facts.readerCancelAcked = true;
      },
    );
  };
  const onStop = (): void => {
    guard.stop('stopped');
    cancelReader();
  };
  if (input.signal.aborted) {
    onStop();
  } else {
    input.signal.addEventListener('abort', onStop, { once: true });
  }

  let refused = false;
  let streamError: unknown;
  let lastSize = -Infinity;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) {
        break;
      }
      if (input.signal.aborted) {
        break;
      }
      const part = next.value;
      if (env.mode === 'text') {
        if (isTextDelta(part)) {
          if (!(await input.emitPreview('append', part.text))) {
            refused = true;
            break;
          }
        }
      } else {
        const size = JSON.stringify(part).length;
        if (size - lastSize >= (env.coalesce ?? 1)) {
          lastSize = size;
          if (!(await input.emitPreview('replace', part))) {
            refused = true;
            break;
          }
        }
      }
    }
  } catch (error) {
    streamError = error;
  }

  const stopped = input.signal.aborted || refused;
  if (stopped) {
    cancelReader();
  }
  const wait = new AbortController();
  const verdict = await Promise.race([
    Promise.all([
      cancelled,
      guard.sourceCancellation()?.catch(() => undefined),
    ]).then(() => 'ok' as const),
    clock.sleep(CLEANUP_MS, wait.signal).then(() => 'cap' as const),
  ]);
  wait.abort();
  input.signal.removeEventListener('abort', onStop);
  const cleanup = verdict === 'ok' ? 'confirmed' : 'unconfirmed';
  const quantity = facts.textUnitsSeen;

  if (stopped) {
    return { kind: 'interrupted', code: 'stopped', cleanup, quantity };
  }
  if (streamError !== undefined || facts.errors.length > 0) {
    return { kind: 'failed', code: 'stream-error', cleanup, quantity };
  }
  if (context === undefined || stepText === undefined || facts.stepEnds !== 1) {
    return { kind: 'incomplete', code: 'no-terminal', cleanup, quantity };
  }
  const finish = facts.finishChunks;
  if (finish.length !== 1 || facts.stepFinish !== 'stop') {
    return {
      kind: 'incomplete',
      code: `finish-${facts.stepFinish ?? 'none'}`,
      cleanup,
      quantity,
    };
  }
  try {
    const value = await env.output.parseCompleteOutput(
      { text: stepText },
      context,
    );
    return { kind: 'candidate', value, cleanup, quantity };
  } catch {
    return { kind: 'invalid', code: 'schema', cleanup, quantity };
  }
}

function streamFixture(env: StreamEnv) {
  return makePorts((input) => streamAttempt(env, input));
}
function textEnv(
  model: LanguageModelV4,
  over: Partial<StreamEnv> = {},
): StreamEnv {
  return {
    model,
    mode: 'text',
    output: outputs.text(),
    caps: CAPS,
    facts: newFacts(),
    ...over,
  };
}
function structuredEnv(
  model: LanguageModelV4,
  over: Partial<StreamEnv> = {},
): StreamEnv {
  return {
    model,
    mode: 'structured',
    output: outputs.object(),
    caps: CAPS,
    facts: newFacts(),
    ...over,
  };
}

test.afterEach(() => {
  assert.equal(
    unexpectedNetworkAttempts,
    0,
    'no global fetch call in any case',
  );
  assert.equal(globalThis.fetch, globalFetchSentinel);
});

// ======================================================================================================
// Complete generation: native generateText under the shared owner loop
// ======================================================================================================
const COMPLETE_CASES = [
  {
    name: 'text',
    output: outputs.text,
    wire: 'fixture answer',
    expected: 'fixture answer',
  },
  {
    name: 'object',
    output: outputs.object,
    wire: JSON.stringify({ name: 'oak' }),
    expected: { name: 'oak' },
  },
  {
    name: 'array',
    output: outputs.array,
    wire: JSON.stringify({ elements: [{ name: 'oak' }, { name: 'pine' }] }),
    expected: [{ name: 'oak' }, { name: 'pine' }],
  },
  {
    name: 'choice',
    output: outputs.choice,
    wire: JSON.stringify({ result: 'pine' }),
    expected: 'pine',
  },
] as const;

for (const mode of COMPLETE_CASES) {
  test(`complete ${mode.name}: OpenRouter wire and typed V4 run the same policy, POSTs counted apart from doGenerate`, async () => {
    // Real adapter: one local POST, one native doGenerate.
    const wire = openRouter([() => completion(mode.wire)]);
    const wired = counted(wire.model);
    const a = makePorts((input) =>
      completeAttempt(wired.model, mode.output(), input),
    );
    const accepted = await drive(a.ports);
    assert.equal(accepted.kind, 'accepted');
    if (accepted.kind === 'accepted') {
      assert.deepEqual(accepted.candidate, mode.expected);
    }
    assert.equal(wire.posts(), 1);
    assert.deepEqual(wired.counts, { doGenerate: 1, doStream: 0 });
    assert.deepEqual(a.log.close, ['accepted']);
    assert.equal(a.log.generate, 1);

    // Independent typed model: different provider/modelId, zero POSTs, same outcome shape.
    const v4 = v4Model({
      provider: 'other-provider',
      modelId: 'other-model',
      generateText: mode.wire,
    });
    const nativeCounted = counted(v4.model);
    const b = makePorts((input) =>
      completeAttempt(nativeCounted.model, mode.output(), input),
    );
    const second = await drive(b.ports);
    assert.equal(second.kind, 'accepted');
    if (second.kind === 'accepted') {
      assert.deepEqual(second.candidate, mode.expected);
    }
    assert.deepEqual(nativeCounted.counts, { doGenerate: 1, doStream: 0 });
    assert.equal(v4.model.provider, 'other-provider');
    assert.notEqual(v4.model.provider, wire.model.provider);
  });
}

test('complete type inference: native output types flow without a cast', async () => {
  const wire = openRouter([() => completion(JSON.stringify({ name: 'oak' }))]);
  const result = await generateText({
    model: wire.model,
    prompt: 'hi',
    output: outputs.object(),
    maxRetries: 0,
  });
  const name: string = result.output.name;
  // @ts-expect-error the inferred object output has no numeric name
  const wrong: number = result.output.name;
  assert.equal(name, 'oak');
  void wrong;
});

test('complete outcome mapping: non-stop finishes and tool calls are never accepted or regenerated', async () => {
  const cases: { name: string; step: Step; code: string }[] = [
    {
      name: 'length with parsable output',
      step: () => completion(JSON.stringify({ name: 'oak' }), 'length'),
      code: 'finish-length',
    },
    {
      name: 'length with malformed output keeps the raw non-stop classification',
      step: () => completion('{"name":', 'length'),
      code: 'finish-length',
    },
    {
      name: 'content filter',
      step: () => completion('', 'content_filter'),
      code: 'finish-content-filter',
    },
    {
      name: 'tool call proposed with none offered',
      step: () =>
        completion(null, 'tool_calls', {
          tool_calls: [
            {
              id: 'c1',
              type: 'function',
              function: { name: 'x', arguments: '{}' },
            },
          ],
        }),
      code: 'finish-tool-calls',
    },
  ];
  for (const c of cases) {
    const wire = openRouter([c.step, c.step]);
    const f = makePorts((input) =>
      completeAttempt(wire.model, outputs.object(), input),
    );
    const outcome = await drive(f.ports);
    assert.equal(outcome.kind, 'terminal', c.name);
    if (outcome.kind === 'terminal') {
      assert.equal(outcome.reason, 'rejected', c.name);
      assert.equal(outcome.code, c.code, c.name);
    }
    assert.equal(wire.posts(), 1, `${c.name}: no regeneration`);
    assert.equal(f.log.generate, 1, c.name);
  }
});

test('complete outcome mapping: a normal malformed result is invalid and regenerates once, wrong tree name is a semantic reject', async () => {
  const wire = openRouter([
    () => completion('{"name": 5}'),
    () => completion(JSON.stringify({ name: 'birch' })),
    () => completion(JSON.stringify({ name: 'oak' })),
  ]);
  const f = makePorts(
    (input) => completeAttempt(wire.model, outputs.object(), input),
    {
      validateSemantics: (value) =>
        typeof value === 'object' &&
        value !== null &&
        'name' in value &&
        (value.name === 'oak' || value.name === 'pine')
          ? { valid: true }
          : { valid: false, code: 'not-a-tree' },
    },
  );
  const outcome = await drive(f.ports);
  assert.equal(outcome.kind, 'accepted');
  assert.equal(wire.posts(), 3, 'invalid schema, invalid tree, then valid');
  assert.equal(f.log.reserve, 3);
  assert.equal(f.log.generate, 3);
  // The fourth physical ordinal is refused by the independent cap, not by the policy cap alone.
  const capped = openRouter([
    () => completion('{"name": 5}'),
    () => completion('{"name": 6}'),
  ]);
  const g = makePorts((input) =>
    completeAttempt(capped.model, outputs.object(), input),
  );
  const refused = await drive(g.ports, { maxPhysicalOrdinals: 2 });
  assert.equal(refused.kind, 'terminal');
  if (refused.kind === 'terminal') {
    // The invalid second result cannot start a third ordinal; it is rejected, not regenerated.
    assert.equal(refused.reason, 'rejected');
    assert.equal(refused.code, 'schema');
  }
  assert.equal(capped.posts(), 2);
});

test('complete wire: maxRetries 0 means one POST for a retryable failure; a lost settlement ACK is not regeneration', async () => {
  const wire = openRouter([
    () => jsonResponse({ error: { message: 'busy', code: 503 } }, 503),
    () => completion('never reached'),
  ]);
  const f = makePorts((input) =>
    completeAttempt(wire.model, outputs.text(), input),
  );
  const outcome = await drive(f.ports, { maxLogicalAttempts: 1 });
  assert.equal(outcome.kind, 'terminal');
  if (outcome.kind === 'terminal') {
    // The default fixture settles a transient as not-sent after authorization: never resent.
    assert.equal(outcome.reason, 'unresolved-effect');
    assert.equal(outcome.code, 'authorization-unreleased');
  }
  assert.equal(wire.posts(), 1, 'the SDK performed no hidden retry');

  const lost = openRouter([() => completion('answer')]);
  const g = makePorts(
    (input) => completeAttempt(lost.model, outputs.text(), input),
    { settleAttempt: async () => ({ kind: 'ack-unknown' }) },
  );
  const second = await drive(g.ports);
  assert.equal(second.kind, 'terminal');
  if (second.kind === 'terminal') {
    assert.equal(second.reason, 'settlement-unconfirmed');
  }
  assert.equal(lost.posts(), 1);
  assert.equal(g.log.generate, 1);
  assert.deepEqual(g.log.close, ['settlement-unconfirmed']);
});

// ======================================================================================================
// Streaming: experimental_streamTextLowMemory behind the guard
// ======================================================================================================
function assertNativeStreamingEvidence(f: Facts): void {
  assert.deepEqual(f.forbidden, [], 'zero forbidden result getters');
  for (const key of ['onEnd', 'onFinish', 'consumeStream']) {
    assert.ok(!f.callbackKeys.includes(key), `${key} is not registered`);
  }
  assert.equal(f.projections, 1, 'one reader');
  assert.equal(f.stepEnds, 1, 'one onStepEnd');
  assert.equal(f.finishChunks.length, 1, 'one aggregate finish chunk');
  assert.equal(f.errors.length, 0);
  assert.equal(f.aborts, 0);
}

test('stream text over the real adapter: preview before EOF, one reader/no tee, second projection throws, accepted after terminal', async () => {
  const first = barrier();
  const body = bodyTrack();
  const frames = textFrames(['Hello', ' world']);
  const gated: Frame[] = [
    frames[0] ?? '',
    frames[1] ?? '',
    async () => {
      await first.promise; // the sink must have seen "Hello" before the second delta exists
      return frames[2];
    },
    ...frames.slice(3),
  ];
  const wire = openRouter([() => sse(gated, body)]);
  const wired = counted(wire.model);
  const env = textEnv(wired.model, { wire, probeSecondProjection: true });
  const f = streamFixture(env);
  f.ports.preview = previewTo(async (c) => {
    f.log.previews.push(c);
    if (f.log.previews.length === 1) {
      first.resolve();
    }
  });
  const outcome = await drive(f.ports);
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.equal(outcome.candidate, 'Hello world');
    assert.equal(outcome.previewAttempted, true);
  }
  assert.deepEqual(
    f.log.previews.map((p) => [p.mode, p.value]),
    [
      ['append', 'Hello'],
      ['append', ' world'],
    ],
  );
  assertNativeStreamingEvidence(env.facts);
  assert.deepEqual(env.facts.secondProjectionErrors, [
    'fullStream: AI_StreamAlreadyConsumedError',
    'partialOutputStream: AI_StreamAlreadyConsumedError',
  ]);
  assert.equal(wire.posts(), 1, 'one local POST');
  assert.deepEqual(wired.counts, { doGenerate: 0, doStream: 1 });
  assert.equal(env.guard?.state().doStreamCalls, 1);
  assert.equal(env.guard?.state().sourceCancels, 0);
  assert.equal(body.cancelled.done(), false, 'a clean EOF needs no cancel');
  assert.equal(wire.rawBytes(), env.guard?.state().rawBytes);
  assert.equal(wire.rawBytes(), totalBytes(frames));
  assert.deepEqual(f.log.close, ['accepted']);
});

test('stream structured over the real adapter: snapshots replace, final parse is native and separate', async () => {
  const json = JSON.stringify({ name: 'oak' });
  const pieces = ['{"na', 'me":"o', 'ak"}'];
  assert.equal(pieces.join(''), json);
  const wire = openRouter([() => sse(textFrames(pieces), bodyTrack())]);
  const env = structuredEnv(wire.model, { wire, probeSecondProjection: true });
  const f = streamFixture(env);
  const outcome = await drive(f.ports);
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.deepEqual(outcome.candidate, { name: 'oak' });
  }
  assert.ok(f.log.previews.length >= 1);
  assert.ok(f.log.previews.every((p) => p.mode === 'replace'));
  assert.deepEqual(f.log.previews.at(-1)?.value, { name: 'oak' });
  assertNativeStreamingEvidence(env.facts);
  assert.equal(wire.posts(), 1);

  // Final parse, not the preview, decides: a wrong final value is invalid and was previewed.
  const bad = openRouter([
    () => sse(textFrames(['{"name":', '5}']), bodyTrack()),
  ]);
  const badEnv = structuredEnv(bad.model, { wire: bad });
  const g = streamFixture(badEnv);
  const rejected = await drive(g.ports);
  assert.equal(rejected.kind, 'terminal');
  if (rejected.kind === 'terminal') {
    assert.equal(rejected.reason, 'rejected');
    assert.equal(rejected.previewAttempted, true);
  }
  assert.equal(bad.posts(), 1, 'no regeneration after a preview handoff');
  assert.equal(g.log.generate, 1);
});

test('stream over an independent typed V4 source goes through the same guard and policy (text and structured)', async () => {
  const text = v4Model({ items: v4Parts(['Hel', 'lo']) });
  const textEnvironment = textEnv(text.model);
  const a = streamFixture(textEnvironment);
  const first = await drive(a.ports);
  assert.equal(first.kind, 'accepted');
  if (first.kind === 'accepted') {
    assert.equal(first.candidate, 'Hello');
  }
  assertNativeStreamingEvidence(textEnvironment.facts);
  assert.equal(text.counts.doStream, 1);
  assert.equal(text.counts.doGenerate, 0);

  const structured = v4Model({
    provider: 'other',
    items: v4Parts(['{"name":', '"pine"}']),
  });
  const structuredEnvironment = structuredEnv(structured.model);
  const b = streamFixture(structuredEnvironment);
  const second = await drive(b.ports);
  assert.equal(second.kind, 'accepted');
  if (second.kind === 'accepted') {
    assert.deepEqual(second.candidate, { name: 'pine' });
  }
  assertNativeStreamingEvidence(structuredEnvironment.facts);
  assert.equal(structured.counts.doStream, 1);
});

test('stream array and choice partials are native replacements and final-parsed', async () => {
  const array = v4Model({
    items: v4Parts(['{"elements":[{"name":"oak"},', '{"name":"pine"}]}']),
  });
  const arrayEnv = structuredEnv(array.model, { output: outputs.array() });
  const outcome = await drive(streamFixture(arrayEnv).ports);
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.deepEqual(outcome.candidate, [{ name: 'oak' }, { name: 'pine' }]);
  }

  const choice = v4Model({ items: v4Parts(['{"result":', '"pine"}']) });
  const choiceEnv = structuredEnv(choice.model, { output: outputs.choice() });
  const picked = await drive(streamFixture(choiceEnv).ports);
  assert.equal(picked.kind, 'accepted');
  if (picked.kind === 'accepted') {
    assert.equal(picked.candidate, 'pine');
  }
});

test('stream adversarial terminals: truncated, non-normal, mid-stream error and missing finish are never accepted or retried', async () => {
  const cases: {
    name: string;
    wire: () => Response;
    expectReason: 'rejected' | 'failed';
  }[] = [
    {
      name: 'truncated before terminal',
      wire: () => sse(textFrames(['Hel'], null), bodyTrack()),
      expectReason: 'rejected',
    },
    {
      name: 'normal EOF with length finish',
      wire: () => sse(textFrames(['Hel'], 'length'), bodyTrack()),
      expectReason: 'rejected',
    },
    {
      name: 'in-band error object',
      wire: () =>
        sse(
          [
            chunk({ role: 'assistant', content: 'Hel' }),
            `data: ${JSON.stringify({ error: { message: 'boom', code: 500 } })}\n\n`,
          ],
          bodyTrack(),
        ),
      expectReason: 'failed',
    },
  ];
  for (const c of cases) {
    const wire = openRouter([c.wire, c.wire]);
    const env = textEnv(wire.model, { wire });
    const f = streamFixture(env);
    const outcome = await drive(f.ports);
    assert.equal(outcome.kind, 'terminal', c.name);
    if (outcome.kind === 'terminal') {
      assert.equal(outcome.reason, c.expectReason, c.name);
    }
    assert.equal(wire.posts(), 1, `${c.name}: one POST, no hidden retry`);
    assert.equal(f.log.generate, 1, c.name);
    assert.deepEqual(env.facts.forbidden, [], c.name);
  }
});

test('stream: tiny frames within the event cap are accepted; metadata and error parts are not preview', async () => {
  const deltas = Array.from({ length: 2000 }, () => 'x');
  const source = v4Model({
    items: [
      { type: 'stream-start', warnings: [] },
      { type: 'response-metadata', id: 'r1', modelId: 'm' },
      ...v4Parts(deltas).slice(1),
    ],
  });
  const env = textEnv(source.model);
  const f = streamFixture(env);
  const outcome = await drive(f.ports, { maxPreviewCount: 8192 });
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.equal(String(outcome.candidate).length, 2000);
  }
  assert.equal(f.log.previews.length, 2000);
  assert.ok(
    f.log.previews.every((p) => p.mode === 'append' && p.value === 'x'),
  );
  assert.ok((env.guard?.state().events ?? 0) <= CAPS.events);
});

// ---- caps: accepted at the limit, refused one over, before the SDK sees the part -------------------------------
test('guard caps: at the limit passes; one over aborts before the SDK sees the part, with one tracked source cancel and no retry', async () => {
  const deltas = ['aaaaa', 'bbbbb', 'ccccc', 'ddddd']; // 20 units
  const parts = v4Parts(deltas);
  const roomy = {
    events: 1000,
    textUnits: 1000,
    metadataBytes: 8192,
    rawBytes: 16384,
  };
  const cases: {
    name: string;
    caps: StreamGuardCaps;
    expectReason: string;
    seenAtMost: (f: Facts) => void;
  }[] = [
    {
      name: 'text units',
      caps: { ...roomy, textUnits: 19 },
      expectReason: 'text-limit',
      seenAtMost: (f) => assert.ok(f.textUnitsSeen <= 15, `${f.textUnitsSeen}`),
    },
    {
      name: 'events',
      caps: { ...roomy, events: parts.length - 1 },
      expectReason: 'event-limit',
      seenAtMost: (f) => assert.equal(f.finishChunks.length, 0),
    },
    {
      name: 'metadata bytes',
      caps: { ...roomy, metadataBytes: 100 },
      expectReason: 'metadata-limit',
      seenAtMost: (f) => assert.equal(f.finishChunks.length, 0),
    },
  ];
  for (const c of cases) {
    const accepted = v4Model({ items: parts });
    const exactCaps: StreamGuardCaps = {
      ...roomy,
      events: parts.length,
      textUnits: 20,
    };
    const okEnv = textEnv(accepted.model, { caps: exactCaps });
    const ok = await drive(streamFixture(okEnv).ports);
    assert.equal(ok.kind, 'accepted', `${c.name}: exactly at the limit`);

    const over = v4Model({ items: parts });
    const env = textEnv(over.model, { caps: c.caps });
    const f = streamFixture(env);
    const outcome = await drive(f.ports);
    assert.equal(outcome.kind, 'terminal', c.name);
    assert.equal(env.guard?.state().stopReason, c.expectReason, c.name);
    assert.equal(env.guard?.state().sourceCancels, 1, `${c.name}: one cancel`);
    await env.guard?.sourceCancellation();
    assert.equal(over.track.cancels, 1, `${c.name}: source got it`);
    assert.equal(over.counts.doStream, 1, `${c.name}: no second native call`);
    assert.equal(f.log.generate, 1, `${c.name}: no regeneration`);
    c.seenAtMost(env.facts);
  }
});

test('guard caps: unsupported parts (tool result, source) are refused before the SDK', async () => {
  const bad: LanguageModelV4StreamPart[] = [
    {
      type: 'tool-result',
      toolCallId: 'c1',
      toolName: 'x',
      result: {},
    },
    { type: 'source', sourceType: 'url', id: 's1', url: 'https://x.invalid' },
  ];
  for (const part of bad) {
    const parts = v4Parts(['a']);
    const items = [parts[0], part, ...parts.slice(1)].filter(
      (p): p is LanguageModelV4StreamPart => p !== undefined,
    );
    const source = v4Model({ items });
    const env = textEnv(source.model);
    const f = streamFixture(env);
    const outcome = await drive(f.ports);
    assert.equal(outcome.kind, 'terminal', part.type);
    assert.equal(env.guard?.state().stopReason, 'unsupported-part', part.type);
    assert.equal(
      env.facts.chunkTypes[part.type] ?? 0,
      0,
      `SDK never saw ${part.type}`,
    );
    assert.equal(source.track.cancels, 1, part.type);
  }
});

test('guard cap B: the transport raw-byte counter stops the HTTP body at the limit plus one byte, before the SDK decodes the excess', async () => {
  const frames = textFrames(Array.from({ length: 20 }, () => 'x'.repeat(50)));
  const total = totalBytes(frames);
  const roomy = (rawBytes: number): StreamGuardCaps => ({
    events: 1000,
    textUnits: 1000,
    metadataBytes: 4000,
    rawBytes,
  });
  const exact = openRouter([() => sse(frames, bodyTrack())]);
  const exactEnv = textEnv(exact.model, { wire: exact, caps: roomy(total) });
  const accepted = await drive(streamFixture(exactEnv).ports);
  assert.equal(accepted.kind, 'accepted', 'exactly at cap B');

  const body = bodyTrack();
  const over = openRouter([
    () => sse(frames, body),
    () => sse(frames, bodyTrack()),
  ]);
  const env = textEnv(over.model, { wire: over, caps: roomy(total - 1) });
  const f = streamFixture(env);
  const outcome = await drive(f.ports);
  assert.equal(outcome.kind, 'terminal');
  assert.equal(env.guard?.state().stopReason, 'raw-body-limit');
  assert.equal(env.guard?.state().sourceCancels, 1);
  assert.equal(over.posts(), 1, 'no resend');
  assert.equal(f.log.generate, 1);
  assert.equal(
    env.facts.finishChunks.length,
    0,
    'the SDK never saw the terminal',
  );
});

// ---- a long realistic stream within the caps -----------------------------------------------------------------------------
test('8k code units in token-sized events complete within the caps (V4 source, text and structured)', async (t) => {
  const rssBefore = process.memoryUsage().rss;
  const tokens = Array.from({ length: 2048 }, () => 'abcd'); // 8192 units
  const source = v4Model({ items: v4Parts(tokens) });
  const env = textEnv(source.model);
  const f = streamFixture(env);
  const started = performance.now();
  const outcome = await drive(f.ports);
  const elapsed = performance.now() - started;
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.equal(String(outcome.candidate).length, 8192);
  }
  const state = env.guard?.state();
  assert.equal(state?.textUnits, 8192);
  assert.ok((state?.events ?? 0) <= CAPS.events);
  assert.equal(f.log.previews.length, 2048);
  assertNativeStreamingEvidence(env.facts);

  // Structured: a growing object, snapshots coalesced to <= 1 KiB of growth per handoff (256 KiB preview cap).
  const body = 'a'.repeat(8000);
  const slices = Array.from({ length: 8000 / 16 }, (_, i) =>
    body.slice(i * 16, i * 16 + 16),
  );
  const json = [`{"name":"`, ...slices, `"}`];
  const bigSchema = z.strictObject({ name: z.string().max(8192) });
  const structured = v4Model({ items: v4Parts(json) });
  const sEnv = structuredEnv(structured.model, {
    output: Output.object({ schema: bigSchema }),
    coalesce: 1024,
  });
  const g = streamFixture(sEnv);
  const sStart = performance.now();
  const sOutcome = await drive(g.ports);
  const sElapsed = performance.now() - sStart;
  assert.equal(sOutcome.kind, 'accepted');
  assert.ok(g.log.previews.length >= 1 && g.log.previews.length < 64);
  assert.ok((sEnv.guard?.state().events ?? 0) <= CAPS.events);
  assert.ok(
    sElapsed < 9000,
    'worst-case growing partial stays inside the total bound',
  );

  // Un-coalesced growing snapshots exceed the 256 KiB preview budget: a finding, not widened.
  const dense = v4Model({ items: v4Parts(json) });
  const denseEnv = structuredEnv(dense.model, {
    output: Output.object({ schema: bigSchema }),
  });
  const h = streamFixture(denseEnv);
  const denseOutcome = await drive(h.ports);
  t.diagnostic(
    `info-only: text ${elapsed.toFixed(0)} ms, structured ${sElapsed.toFixed(0)} ms, rss delta ${(
      (process.memoryUsage().rss - rssBefore) /
      1024 /
      1024
    ).toFixed(1)} MiB; un-coalesced structured => ${
      denseOutcome.kind === 'terminal'
        ? `${denseOutcome.reason}/${denseOutcome.code} after ${h.log.previews.length} handoffs`
        : denseOutcome.kind
    }`,
  );
  // The cumulative preview cap now turns preview off; the funded step still finishes.
  assert.equal(denseOutcome.kind, 'accepted');
  if (denseOutcome.kind === 'accepted') {
    assert.equal(denseOutcome.previewAttempted, true);
  }
  assert.equal(dense.counts.doStream, 1);
});

const REAL_WIRE_UNITS = 8192;
async function runRealWire(caps: StreamGuardCaps, unitsPerEvent: number) {
  const pieces = Array.from({ length: REAL_WIRE_UNITS / unitsPerEvent }, () =>
    'a'.repeat(unitsPerEvent),
  );
  const frames = textFrames(pieces);
  const wire = openRouter([() => sse(frames, bodyTrack())]);
  const counting = counted(wire.model);
  const env = textEnv(counting.model, { wire, caps });
  const f = streamFixture(env);
  const outcome = await drive(f.ports, { maxPreviewCount: 8192 });
  return { outcome, env, f, wire, counting, total: totalBytes(frames) };
}
const headroom = (caps: StreamGuardCaps, state: StreamGuardState) =>
  `events ${caps.events - state.events}, text ${caps.textUnits - state.textUnits}, metadata ${caps.metadataBytes - state.metadataBytes} B, raw ${caps.rawBytes - state.rawBytes} B`;

test('SELECTED profile: 8,192 code units over the real adapter wire in 4-, 16- and 64-unit events succeed with exact output and native terminal validation', async (t) => {
  for (const units of [4, 16, 64]) {
    const r = await runRealWire(SELECTED_PROFILE, units);
    const state = r.env.guard?.state();
    assert.ok(state, `${units}: guard state`);
    t.diagnostic(
      `measured ${units}-unit events: events=${state.events} metadata=${state.metadataBytes} B raw=${state.rawBytes} B text=${state.textUnits} units; headroom ${headroom(SELECTED_PROFILE, state)}`,
    );
    assert.equal(r.outcome.kind, 'accepted', `${units}-unit events`);
    if (r.outcome.kind === 'accepted') {
      assert.equal(String(r.outcome.candidate), 'a'.repeat(REAL_WIRE_UNITS));
    }
    assert.equal(state.stopReason, undefined);
    assert.equal(state.textUnits, REAL_WIRE_UNITS);
    assert.equal(state.sourceCancels, 0);
    assert.equal(state.rawBytes, r.total);
    assert.equal(r.wire.posts(), 1, 'one POST');
    assert.deepEqual(r.counting.counts, { doGenerate: 0, doStream: 1 });
    assert.equal(r.f.log.generate, 1, 'no regeneration');
    assertNativeStreamingEvidence(r.env.facts);
  }
});

test('RESTRICTIVE profile (original M 64 KiB / B 256 KiB) intentional cap-refusal witnesses: 4- and 16-unit events refuse deterministically (not realistic-stream success)', async (t) => {
  for (const units of [16, 4]) {
    const r = await runRealWire(RESTRICTIVE_PROFILE, units);
    const state = r.env.guard?.state();
    t.diagnostic(
      `restrictive ${units}-unit events: stop=${state?.stopReason} events=${state?.events} metadata=${state?.metadataBytes} B raw=${state?.rawBytes} B text=${state?.textUnits}`,
    );
    assert.equal(r.outcome.kind, 'terminal', `${units}-unit events`);
    assert.ok(
      state?.stopReason === 'metadata-limit' ||
        state?.stopReason === 'raw-body-limit',
      `${units}: ${state?.stopReason}`,
    );
    assert.equal(state?.sourceCancels, 1, 'one source cancel');
    await r.env.guard?.sourceCancellation();
    assert.equal(r.counting.counts.doStream, 1, 'no second doStream');
    assert.equal(r.wire.posts(), 1, 'no resend');
    assert.equal(r.f.log.generate, 1, 'no regeneration');
    assert.equal(r.env.facts.finishChunks.length, 0, 'no terminal reached');
  }
});

// ---- every SELECTED cap independently exceeded: refused deterministically, one cancel, no second invocation ----
async function assertCleanRefusal(
  env: StreamEnv,
  f: ReturnType<typeof streamFixture>,
  doStreams: () => number,
  reason: string,
) {
  const outcome = await drive(f.ports, { maxPreviewCount: 8192 });
  assert.equal(outcome.kind, 'terminal', reason);
  assert.equal(env.guard?.state().stopReason, reason);
  assert.equal(env.guard?.state().sourceCancels, 1, `${reason}: one cancel`);
  await env.guard?.sourceCancellation();
  assert.equal(doStreams(), 1, `${reason}: no second invocation`);
  assert.equal(f.log.generate, 1, `${reason}: no regeneration`);
  assert.equal(env.facts.finishChunks.length, 0, `${reason}: no terminal`);
}

test('SELECTED profile caps: N, T and M are accepted at the limit and refused one over', async () => {
  // Events: stream-start + text-start + k deltas + text-end + finish = k + 4.
  for (const [over, reason] of [
    [false, undefined],
    [true, 'event-limit'],
  ] as const) {
    const parts = v4Parts(
      Array.from(
        { length: SELECTED_PROFILE.events - 4 + (over ? 1 : 0) },
        () => 'a',
      ),
    );
    assert.equal(parts.length, SELECTED_PROFILE.events + (over ? 1 : 0));
    const source = v4Model({ items: parts });
    const env = textEnv(source.model);
    const f = streamFixture(env);
    if (reason === undefined) {
      const outcome = await drive(f.ports, { maxPreviewCount: 8192 });
      assert.equal(outcome.kind, 'accepted', 'events == N');
      assert.equal(env.guard?.state().events, SELECTED_PROFILE.events);
    } else {
      await assertCleanRefusal(env, f, () => source.counts.doStream, reason);
      assert.equal(source.track.cancels, 1);
    }
  }
  // Text: T and T+1 code units in 1,024-unit events.
  for (const total of [
    SELECTED_PROFILE.textUnits,
    SELECTED_PROFILE.textUnits + 1,
  ]) {
    const full = Math.floor(total / 1024);
    const deltas = Array.from({ length: full }, () => 'a'.repeat(1024));
    if (total % 1024 !== 0) {
      deltas.push('a'.repeat(total % 1024));
    }
    const source = v4Model({ items: v4Parts(deltas) });
    const env = textEnv(source.model);
    const f = streamFixture(env);
    if (total === SELECTED_PROFILE.textUnits) {
      const outcome = await drive(f.ports, { maxPreviewCount: 8192 });
      assert.equal(outcome.kind, 'accepted', 'text == T');
      assert.equal(env.guard?.state().textUnits, total);
    } else {
      await assertCleanRefusal(
        env,
        f,
        () => source.counts.doStream,
        'text-limit',
      );
      assert.equal(source.track.cancels, 1);
    }
  }
  // Metadata: a response-metadata part padded so the metadata total is exactly M, then M + 1.
  const withPad = (pad: number) => {
    const items = v4Parts(['a']);
    items.splice(1, 0, {
      type: 'response-metadata',
      id: 'p'.repeat(pad),
    });
    return items;
  };
  const baseline = v4Model({ items: withPad(0) });
  const baseEnv = textEnv(baseline.model);
  await drive(streamFixture(baseEnv).ports);
  const base = baseEnv.guard?.state().metadataBytes ?? 0;
  const pad = SELECTED_PROFILE.metadataBytes - base;
  for (const extra of [0, 1]) {
    const source = v4Model({ items: withPad(pad + extra) });
    const env = textEnv(source.model);
    const f = streamFixture(env);
    if (extra === 0) {
      const outcome = await drive(f.ports, { maxPreviewCount: 8192 });
      assert.equal(outcome.kind, 'accepted', 'metadata == M');
      assert.equal(
        env.guard?.state().metadataBytes,
        SELECTED_PROFILE.metadataBytes,
      );
    } else {
      await assertCleanRefusal(
        env,
        f,
        () => source.counts.doStream,
        'metadata-limit',
      );
      assert.equal(source.track.cancels, 1);
    }
  }
});

test('SELECTED profile cap B: a real-adapter body of exactly 2 MiB is accepted and one byte more stops the stream before the terminal, with no resend', async () => {
  const base = textFrames(['ok']);
  const baseBytes = totalBytes(base);
  const padded = (size: number) => {
    const comment = `: ${'p'.repeat(size - baseBytes - 4)}\n\n`; // SSE comment: ignored by the parser
    return [base[0] ?? '', comment, ...base.slice(1)];
  };
  const exactFrames = padded(SELECTED_PROFILE.rawBytes);
  assert.equal(totalBytes(exactFrames), SELECTED_PROFILE.rawBytes);
  const exact = openRouter([() => sse(exactFrames, bodyTrack())]);
  const exactEnv = textEnv(exact.model, { wire: exact });
  const accepted = await drive(streamFixture(exactEnv).ports);
  assert.equal(accepted.kind, 'accepted', 'raw == B');
  assert.equal(exactEnv.guard?.state().rawBytes, SELECTED_PROFILE.rawBytes);

  const overFrames = padded(SELECTED_PROFILE.rawBytes + 1);
  const body = bodyTrack();
  const over = openRouter([
    () => sse(overFrames, body),
    () => sse(overFrames, bodyTrack()),
  ]);
  const counting = counted(over.model);
  const env = textEnv(counting.model, { wire: over });
  const f = streamFixture(env);
  await assertCleanRefusal(
    env,
    f,
    () => counting.counts.doStream,
    'raw-body-limit',
  );
  assert.equal(over.posts(), 1, 'no resend');
});

// ---- cancellation and cleanup -----------------------------------------------------------------------------------------------
test('cancel reaches the reader and the HTTP body (abort while a read is pending), with independent barriers', async () => {
  const body = bodyTrack();
  const hold = barrier();
  const wire = openRouter([
    () =>
      sse(
        [
          chunk({ role: 'assistant', content: 'Hel' }),
          chunk({ content: 'lo' }),
          async () => {
            await hold.promise; // provider stalls: a read is pending
            return undefined;
          },
        ],
        body,
      ),
  ]);
  const env = textEnv(wire.model, { wire });
  const f = streamFixture(env);
  const controller = new AbortController();
  f.ports.preview = previewTo(async (c) => {
    f.log.previews.push(c);
    if (c.value === 'lo') {
      controller.abort();
    } // owner cancellation after preview
  });
  const outcome = await drive(f.ports, {}, controller.signal);
  assert.equal(outcome.kind, 'terminal');
  if (outcome.kind === 'terminal') {
    assert.equal(outcome.reason, 'cancelled');
  }
  await Promise.race([body.cancelled.promise, sleep(2000)]);
  assert.equal(body.cancelled.done(), true, 'the body saw cancel');
  assert.equal(
    env.facts.readerCancelAcked,
    true,
    'the owner reader was cancelled',
  );
  assert.equal(env.guard?.state().sourceCancels, 1);
  assert.equal(wire.posts(), 1, 'no resend');
  assert.equal(f.log.previews.length, 2);
  hold.resolve();
  await sleep(20);
  assert.equal(f.log.previews.length, 2, 'no handoff after the sticky stop');
  assert.ok(env.facts.finishChunks.length === 0);
});

test('cancel with a delayed source acknowledgement waits (bounded) and confirms; a never-acknowledged cancel is unconfirmed and refuses the next attempt', async (t) => {
  // Delayed ACK: confirmed within the 2 s cleanup cap.
  const hold = barrier();
  const source = v4Model({
    items: [...v4Parts(['a', 'b']).slice(0, 4), { gate: never() }],
    track: sourceTrack(hold),
  });
  const env = textEnv(source.model);
  const controller = new AbortController();
  const f = streamFixture(env);
  f.ports.preview = previewTo(async (c) => {
    f.log.previews.push(c);
    if (c.value === 'b') {
      controller.abort();
      setTimeout(() => hold.resolve(), 300);
    }
  });
  const started = performance.now();
  const outcome = await drive(f.ports, {}, controller.signal);
  const delayed = performance.now() - started;
  assert.equal(outcome.kind, 'terminal');
  assert.equal(source.track.cancelAck.done(), true);
  assert.ok(delayed >= 250 && delayed < CLEANUP_MS, `waited ${delayed} ms`);
  if (outcome.kind === 'terminal') {
    assert.equal(outcome.reason, 'cancelled');
  }

  // A guard cap stops the stream by itself (no owner stop). With an acknowledged source cancel the attempt ends
  // as an ordinary failure; with a never-acknowledged cancel the cleanup cap fires, cleanup is unconfirmed and the
  // owner loop reports it ahead of every other status.
  const overCap = { ...CAPS, textUnits: 6 };
  const ordinary = v4Model({ items: v4Parts(['aaaaa', 'bbbbb', 'ccccc']) });
  const ordinaryRun = await drive(
    streamFixture(textEnv(ordinary.model, { caps: overCap })).ports,
  );
  assert.equal(ordinaryRun.kind, 'terminal');
  if (ordinaryRun.kind === 'terminal') {
    assert.equal(ordinaryRun.reason, 'failed');
  }
  const stuck = v4Model({
    items: v4Parts(['aaaaa', 'bbbbb', 'ccccc']),
    track: sourceTrack(barrier()),
  });
  const g = streamFixture(textEnv(stuck.model, { caps: overCap }));
  const gStart = performance.now();
  const refused = await drive(g.ports);
  const cleanupElapsed = performance.now() - gStart;
  t.diagnostic(
    `info-only: delayed-cancel wait ${delayed.toFixed(0)} ms; unconfirmed cleanup returned after ${cleanupElapsed.toFixed(0)} ms (cap ${CLEANUP_MS} ms)`,
  );
  assert.equal(refused.kind, 'terminal');
  if (refused.kind === 'terminal') {
    assert.equal(refused.reason, 'cleanup-unconfirmed');
  }
  assert.ok(
    cleanupElapsed >= CLEANUP_MS - 50 && cleanupElapsed < CLEANUP_MS + 800,
  );
  assert.equal(g.log.generate, 1);
  assert.equal(stuck.counts.doStream, 1, 'no new native call');

  // Contrast: an invalid result after a preview handoff is rejected, never regenerated (second source untouched).
  const sources = [
    v4Model({ items: v4Parts(['bad']) }),
    v4Model({ items: v4Parts(['tree']) }),
  ];
  let next = 0;
  const h = makePorts(
    async (input) => {
      const model = sources[next++];
      assert.ok(model);
      return streamAttempt(textEnv(model.model), input);
    },
    {
      validateSemantics: (value) =>
        value === 'tree'
          ? { valid: true }
          : { valid: false, code: 'not-a-tree' },
    },
  );
  const contrast = await drive(h.ports);
  assert.equal(contrast.kind, 'terminal');
  if (contrast.kind === 'terminal') {
    assert.equal(contrast.reason, 'rejected');
    assert.equal(contrast.previewAttempted, true);
  }
  assert.equal(h.log.generate, 1);
  assert.equal(sources[1]?.counts.doStream, 0);
});

test('cancel while doStream is still pending: the late source is cancelled before any read and cannot send again', async () => {
  const setup = barrier();
  const source = v4Model({ items: v4Parts(['x']), setup });
  const env = textEnv(source.model);
  const controller = new AbortController();
  const f = streamFixture(env);
  const run = drive(f.ports, {}, controller.signal);
  await waitFor(() => source.counts.doStream === 1, 'doStream invoked');
  controller.abort();
  const outcome = await run;
  assert.equal(outcome.kind, 'terminal');
  setup.resolve(); // setup completes late
  await Promise.race([source.track.cancelAck.promise, sleep(2000)]);
  assert.equal(
    source.track.cancelAck.done(),
    true,
    'late source acknowledged cancel',
  );
  assert.equal(source.track.reads, 0, 'never read');
  assert.equal(source.counts.doStream, 1, 'no second native call');
  assert.equal(env.guard?.state().stopReason, 'stopped');
  assert.equal(f.log.previews.length, 0);
});

test('abort at every boundary ends terminal, with no success, no preview after the stop and no resend', async () => {
  // Before setup: the owner refuses before reserve/send.
  const pre = new AbortController();
  pre.abort();
  const a = v4Model({});
  const fa = streamFixture(textEnv(a.model));
  const before = await drive(fa.ports, {}, pre.signal);
  assert.equal(before.kind, 'observation-only');
  assert.equal(fa.log.reserve + fa.log.generate + a.counts.doStream, 0);

  // Pending read before the first chunk (HTTP body with no frames yet).
  const body = bodyTrack();
  const hold = barrier();
  const wire = openRouter([
    () =>
      sse(
        [
          async () => {
            await hold.promise;
            return undefined;
          },
        ],
        body,
      ),
  ]);
  const controller = new AbortController();
  const env = textEnv(wire.model, { wire });
  const fb = streamFixture(env);
  const run = drive(fb.ports, {}, controller.signal);
  await waitFor(() => body.pulls >= 1, 'first read pending');
  controller.abort();
  const during = await run;
  assert.equal(during.kind, 'terminal');
  await Promise.race([body.cancelled.promise, sleep(2000)]);
  assert.equal(body.cancelled.done(), true);
  assert.equal(wire.posts(), 1);

  // After the terminal, before acceptance: abort during settlement cannot yield accepted.
  const after = new AbortController();
  const c = v4Model({ items: v4Parts(['ok']) });
  const fc = makePorts((input) => streamAttempt(textEnv(c.model), input), {
    settleAttempt: async (_attempt, result) => {
      after.abort();
      return defaultSettle(result);
    },
  });
  const late = await drive(fc.ports, {}, after.signal);
  assert.equal(late.kind, 'terminal');
  if (late.kind === 'terminal') {
    assert.equal(late.reason, 'cancelled');
  }
  assert.equal(c.counts.doStream, 1);
});

// ---- sink behaviour -----------------------------------------------------------------------------------------------------
test('sink: a stalled publisher never stops, fails or quarantines the step; the drain is bounded at 1 s', async (t) => {
  const release = barrier();
  const source = v4Model({ items: v4Parts(['a', 'b', 'c', 'd']) });
  const env = textEnv(source.model);
  const f = streamFixture(env);
  let calls = 0;
  f.ports.preview = previewTo(async (c) => {
    calls += 1;
    f.log.previews.push(c);
    await release.promise;
  });
  const started = performance.now();
  const outcome = await drive(f.ports);
  const elapsed = performance.now() - started;
  t.diagnostic(
    `info-only: stalled publisher, step returned after ${elapsed.toFixed(0)} ms`,
  );
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.equal(outcome.previewAttempted, true);
  }
  assert.ok(elapsed < DRAIN_MS + 500, `drain bounded: ${elapsed} ms`);
  release.resolve();
  await sleep(50);
  assert.equal(calls, 1, 'the stalled publisher saw exactly the first chunk');
  assert.equal(f.log.generate, 1, 'no regeneration after a preview');
  assert.equal(source.counts.doStream, 1);
  assert.equal(source.track.cancels, 0);
});

test('sink: a throwing publisher turns preview off; the step is accepted, once, with previewAttempted', async () => {
  const wire = openRouter([
    () => sse(textFrames(['a', 'b', 'c']), bodyTrack()),
    () => sse(textFrames(['a', 'b', 'c']), bodyTrack()),
  ]);
  const env = textEnv(wire.model, { wire });
  const f = streamFixture(env);
  f.ports.preview = previewTo(async () => {
    throw new Error('sink failed');
  });
  const outcome = await drive(f.ports);
  assert.equal(outcome.kind, 'accepted');
  if (outcome.kind === 'accepted') {
    assert.equal(outcome.previewAttempted, true);
  }
  assert.equal(wire.posts(), 1);
  assert.equal(f.log.generate, 1);
});

// ---- duplicate while A streams -------------------------------------------------------------------------------------------------
test('duplicate B while A streams: B makes no reserve/send/close/preview call and A completes with one owner closure', async () => {
  const gate = barrier();
  const source = v4Model({
    items: [
      ...v4Parts(['A1']).slice(0, 3),
      { gate: gate.promise },
      { type: 'text-delta', id: 't1', delta: 'A2' },
      ...v4Parts([]).slice(2),
    ],
  });
  const env = textEnv(source.model);
  const a = streamFixture(env);
  const aRun = drive(a.ports);
  await waitFor(() => a.log.previews.length === 1, 'A previewed');

  const b = makePorts(
    async () => {
      throw new Error('B must never generate');
    },
    {
      openTask: async () => ({ kind: 'existing', operationId: 'op-1' }),
      inspectTask: async () => 'open',
    },
  );
  const bAbort = new AbortController();
  const bRun = drive(b.ports, {}, bAbort.signal);
  const bOutcome = await bRun;
  bAbort.abort(); // observer abort after the fact must not touch A
  assert.equal(bOutcome.kind, 'observation-only');
  assert.deepEqual(
    [
      b.log.reserve,
      b.log.authorize,
      b.log.generate,
      b.log.settle,
      b.log.close.length,
      b.log.previews.length,
    ],
    [0, 0, 0, 0, 0, 0],
  );
  assert.equal(a.log.close.length, 0, 'A still owns the task');
  gate.resolve();
  const aOutcome = await aRun;
  assert.equal(aOutcome.kind, 'accepted');
  if (aOutcome.kind === 'accepted') {
    assert.equal(aOutcome.candidate, 'A1A2');
  }
  assert.deepEqual(a.log.close, ['accepted']);
  assert.equal(source.counts.doStream, 1);
});

// ---- time bounds -----------------------------------------------------------------------------------------------------------------------------
test('time bounds: provider stall (chunk 1 s) fires before the 10 s total and ends as a bounded failure with cancel', async (t) => {
  const body = bodyTrack();
  const wire = openRouter([
    () =>
      sse(
        [
          chunk({ role: 'assistant', content: 'Hel' }),
          async () => {
            await never();
            return undefined;
          },
        ],
        body,
      ),
  ]);
  const env = textEnv(wire.model, { wire });
  const f = streamFixture(env);
  const started = performance.now();
  const outcome = await drive(f.ports);
  const elapsed = performance.now() - started;
  t.diagnostic(
    `info-only: chunk stall settled in ${elapsed.toFixed(0)} ms => ${
      outcome.kind === 'terminal'
        ? `${outcome.reason}/${outcome.code}`
        : outcome.kind
    }; sdk errors ${env.facts.errors.length}, aborts ${env.facts.aborts}`,
  );
  assert.equal(outcome.kind, 'terminal');
  assert.ok(elapsed >= CHUNK_MS - 100 && elapsed < CHUNK_MS + CLEANUP_MS + 500);
  assert.equal(wire.posts(), 1);
  assert.equal(body.cancelled.done(), true, 'the stalled body was cancelled');
  assert.equal(f.log.generate, 1);
});

test('time bounds: a trickle that never stalls is cut at the 10 s total deadline, cleaned up and not accepted', async (t) => {
  const body = bodyTrack();
  const trickle: Frame[] = [
    chunk({ role: 'assistant', content: '' }),
    ...Array.from({ length: 40 }, () => async () => {
      await sleep(500);
      return chunk({ content: '.' });
    }),
  ];
  const wire = openRouter([() => sse(trickle, body)]);
  const env = textEnv(wire.model, { wire });
  const f = streamFixture(env);
  const started = performance.now();
  const outcome = await drive(f.ports, { attemptCapMs: TOTAL_MS });
  const elapsed = performance.now() - started;
  t.diagnostic(
    `info-only: trickle cut after ${elapsed.toFixed(0)} ms => ${
      outcome.kind === 'terminal'
        ? `${outcome.reason}/${outcome.code}`
        : outcome.kind
    }`,
  );
  assert.equal(outcome.kind, 'terminal');
  assert.ok(elapsed >= TOTAL_MS - 600 && elapsed < TOTAL_MS + CLEANUP_MS);
  assert.equal(body.cancelled.done(), true);
  assert.equal(wire.posts(), 1);
  assert.equal(f.log.generate, 1);
});
