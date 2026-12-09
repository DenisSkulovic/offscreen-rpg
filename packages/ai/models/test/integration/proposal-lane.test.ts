// AGF-01 T02: the proposal lane (openProposalLane / stepOperation) driven through the pinned native AI SDK
// (`generateText` composed ONLY here, inside `invokeNative`) against the real OpenRouter adapter over a synthetic
// local transport and an independent typed LanguageModelV4. Run only through `pnpm test:proposal`
// (loopback-only network namespace, empty environment). No credential, provider call or real network path is
// used. Erasable TypeScript only. Charge custody, readback and funded usage are C01 and are NOT proven here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { ModelMessage, OutputInterface, ToolSet } from 'ai';
import type {
  AttemptRef,
  FinancialDisposition,
  GenerationClock,
  GenerationPolicy,
  LaneAttempt,
  LaneBinding,
  LaneExecutor,
  LaneNativeRequest,
  LaneNativeResult,
  LaneObservation,
  LaneStepRequest,
  ProposalLaneOpen,
  ProposalLanePorts,
  SettlementResult,
} from '../../dist/execution/execute-generation.js';
import {
  costFromMetadata,
  laneContent,
  laneToolCalls,
  quantityFromUsage,
} from '../../dist/execution/native-mapping.js';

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
    throw new Error('PROPOSAL_OFFLINE_REQUIRED');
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
  Output,
  tool,
  isStepCount,
  NoObjectGeneratedError,
  APICallError,
} = await import('ai');
const { z } = await import('zod');
const { openProposalLane, stepOperation } =
  await import('../../dist/execution/execute-generation.js');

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
const EXECUTOR: LaneExecutor = {
  namespace: 'ns',
  workflowId: 'wf-1',
  runId: 'run-1',
};

test.afterEach(() => {
  assert.equal(
    unexpectedNetworkAttempts,
    0,
    'the global fetch sentinel stayed untouched',
  );
});

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean, what: string, ms = 4000) {
  const start = performance.now();
  while (!predicate()) {
    if (performance.now() - start > ms) {
      throw new Error(`timeout: ${what}`);
    }
    await sleep(5);
  }
}

// ---- clock and policy ---------------------------------------------------------------------------------------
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
    deadlineAt: Date.now() + 10_000,
    marginMs: 50,
    attemptCapMs: 5000,
    maxLogicalAttempts: 5,
    maxPhysicalOrdinals: 5,
    quantityCeiling: 1_000_000,
    quantityPerAttempt: 1000,
    backoffBaseMs: 5,
    backoffMaxMs: 20,
    maxRetryAfterMs: 50,
    cleanupMs: 1000,
    maxPreviewCount: 1,
    maxPreviewBytes: 1,
    ...over,
  };
}

// ---- OpenRouter transport fixture (local, no network) -------------------------------------------------------
// Untyped wire JSON from the synthetic fixture.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;
type FixtureStep = (
  request: Request,
  body: Json,
) => Response | Promise<Response>;
function openRouter(steps: FixtureStep[]) {
  const queue = [...steps];
  const bodies: Json[] = [];
  const urls: string[] = [];
  const transport: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.text();
    assert.ok(text.length <= 16 * 1024, 'fixture request body bound');
    assert.equal(request.method, 'POST');
    const body = text ? (JSON.parse(text) as Json) : {};
    bodies.push(body);
    urls.push(request.url);
    const next = queue.shift();
    if (!next) {
      throw new Error('UNEXPECTED_FIXTURE_CALL');
    }
    return next(request, body);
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
    bodies,
    urls,
    posts: () => bodies.length,
    remaining: () => queue.length,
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
  usage: Json | null = USAGE,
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
    ...(usage === null ? {} : { usage }),
  });
const toolCalls = (...calls: [id: string, name: string, args: string][]) =>
  completion(null, 'tool_calls', {
    tool_calls: calls.map(([id, name, args]) => ({
      id,
      type: 'function',
      function: { name, arguments: args },
    })),
  });
/** A request that never answers; rejects when the SDK aborts the request. */
const hang: FixtureStep = (request) =>
  new Promise<Response>((_resolve, reject) => {
    request.signal.addEventListener(
      'abort',
      () => reject(new DOMException('aborted', 'AbortError')),
      { once: true },
    );
  });

// ---- independent typed LanguageModelV4 (non-HTTP) -----------------------------------------------------------
type V4Usage = Awaited<ReturnType<LanguageModelV4['doGenerate']>>['usage'];
const v4Usage = (total: number | undefined): V4Usage => ({
  inputTokens: { total, noCache: total, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total, text: total, reasoning: 0 },
});
function v4Model(options: {
  content: Awaited<ReturnType<LanguageModelV4['doGenerate']>>['content'];
  finish?: 'stop' | 'tool-calls' | 'length' | 'error' | 'other';
  raw?: string;
  usage?: V4Usage;
}) {
  const seen: Parameters<LanguageModelV4['doGenerate']>[0][] = [];
  const counts = { doGenerate: 0, doStream: 0 };
  const model: LanguageModelV4 = {
    specificationVersion: 'v4',
    provider: 'fixture-native',
    modelId: 'fixture-v4',
    supportedUrls: {},
    async doGenerate(callOptions) {
      counts.doGenerate += 1;
      seen.push(callOptions);
      const finish = options.finish ?? 'stop';
      return {
        content: options.content,
        finishReason: { unified: finish, raw: options.raw ?? finish },
        usage: options.usage ?? v4Usage(7),
        warnings: [],
      };
    },
    async doStream() {
      counts.doStream += 1;
      throw new Error('STREAM_NOT_EXPECTED');
    },
  };
  return { model, counts, seen };
}

// ---- schema-only tools and the structured terminal ----------------------------------------------------------
const toolRegistry = {
  plant: tool({
    description: 'Plant a tree.',
    inputSchema: z.strictObject({ species: z.string().min(1).max(32) }),
  }),
  water: tool({
    description: 'Water a tree.',
    inputSchema: z.strictObject({ litres: z.number().int().min(1).max(20) }),
  }),
} satisfies ToolSet;
const TreeSchema = z.strictObject({ name: z.string().min(1).max(64) });
const treeOutput: OutputInterface = Output.object({ schema: TreeSchema });

// ---- the native composition (test-only; this is the F01 injected port) -------------------------------------
type LaneNative = LaneNativeResult<ModelMessage, unknown>;
function nativeFailure(error: unknown): LaneNative {
  // Thrown errors never carry a counted quantity, except the SDK's own present usage on a structured-output
  // failure. Everything else is absent (never zero) and settles through the lane as unknown.
  if (NoObjectGeneratedError.isInstance(error) && error.usage !== undefined) {
    return {
      kind: 'error',
      transient: false,
      quantity: quantityFromUsage(error.usage),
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
async function invokeNative(
  model: LanguageModelV4,
  request: LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>,
): Promise<LaneNative> {
  try {
    const result = await generateText({
      model,
      instructions: request.instructions,
      messages: [...request.messages],
      ...(request.tools === undefined ? {} : { tools: request.tools }),
      toolChoice: request.toolChoice,
      ...(request.output === undefined ? {} : { output: request.output }),
      stopWhen: isStepCount(1),
      maxRetries: 0,
      abortSignal: request.abortSignal,
    });
    return {
      kind: 'ok',
      finishReason: result.finishReason,
      toolCalls: laneToolCalls(result.toolCalls),
      content: laneContent(result.content),
      responseMessages: result.responseMessages,
      // Never read on a proposal or any non-terminal finish.
      ...(request.output !== undefined && result.finishReason === 'stop'
        ? { object: result.output }
        : {}),
      quantity: quantityFromUsage(result.usage),
      cost: costFromMetadata(result.providerMetadata),
      cleanup: 'confirmed',
    };
  } catch (error) {
    return nativeFailure(error);
  }
}

// ---- fixture disposition port (modeled; no custody claim) --------------------------------------------------
const COMPATIBLE: FinancialDisposition = {
  kind: 'settled-compatible',
  acknowledged: true,
};
const NOT_SENT: FinancialDisposition = { kind: 'not-sent', acknowledged: true };
type Settle = (
  attempt: LaneAttempt,
  observation: LaneObservation,
) => SettlementResult | undefined;
function lane(
  model: LanguageModelV4,
  options: { policy?: Partial<GenerationPolicy>; settle?: Settle } = {},
) {
  const recorded = policy(options.policy);
  const state = {
    logical: 0,
    physical: 0,
    quantity: 0,
    inFlight: false,
    sticky: undefined as string | undefined,
    ids: new Set<string>(),
  };
  const log = {
    binds: 0,
    reserves: [] as AttemptRef[],
    authorizes: 0,
    settles: [] as { attempt: LaneAttempt; observation: LaneObservation }[],
    closes: [] as string[],
    requests: [] as LaneNativeRequest<ModelMessage, ToolSet, OutputInterface>[],
    invokes: 0,
  };
  const ports: ProposalLanePorts<
    ModelMessage,
    ToolSet,
    OutputInterface,
    unknown
  > = {
    clock,
    openTask: async () => ({ kind: 'opened', operationId: 'op-1' }),
    reserveAttempt: async (attempt) => {
      log.reserves.push(attempt);
      return 'reserved';
    },
    authorizeDispatch: async () => {
      log.authorizes += 1;
      return 'authorized';
    },
    closeTask: async (reason) => {
      log.closes.push(reason);
      return 'closed';
    },
    selectTools: (exposure) => {
      const picked: Record<string, ToolSet[string]> = {};
      for (const name of exposure) {
        if (!(name in toolRegistry)) {
          return undefined;
        }
        picked[name] = toolRegistry[name as keyof typeof toolRegistry];
      }
      return picked;
    },
    outputSpec: treeOutput,
    bindStep: async (
      _operationId,
      executor,
      logicalAttemptId,
    ): Promise<LaneBinding> => {
      log.binds += 1;
      if (
        executor.namespace !== EXECUTOR.namespace ||
        executor.workflowId !== EXECUTOR.workflowId ||
        executor.runId !== EXECUTOR.runId
      ) {
        return { kind: 'denied', reason: 'executor' };
      }
      if (state.sticky !== undefined) {
        return { kind: 'denied', reason: 'sticky-stop' };
      }
      if (state.inFlight) {
        return { kind: 'denied', reason: 'in-flight' };
      }
      if (state.ids.has(logicalAttemptId)) {
        return { kind: 'denied', reason: 'duplicate' };
      }
      state.ids.add(logicalAttemptId);
      state.inFlight = true;
      state.logical += 1;
      state.physical += 1;
      return {
        kind: 'bound',
        policy: recorded,
        logicalOrdinal: state.logical,
        physicalOrdinal: state.physical,
        quantity: state.quantity,
        lease: `lease-${state.logical}`,
      };
    },
    settleAttempt: async (attempt, observation) => {
      log.settles.push({ attempt, observation });
      state.inFlight = false;
      if (observation.quantity.state === 'known') {
        state.quantity += observation.quantity.value;
      }
      if (observation.stop !== undefined) {
        state.sticky = observation.stop;
      }
      const result =
        options.settle?.(attempt, observation) ??
        (observation.sent ? COMPATIBLE : NOT_SENT);
      if (result.kind === 'ack-unknown') {
        state.sticky = 'ack-unknown';
      }
      return result;
    },
    invokeNative: async (request) => {
      log.invokes += 1;
      log.requests.push(request);
      return invokeNative(model, request);
    },
  };
  return { ports, log, state, recorded };
}
type StepInput = Omit<LaneStepRequest<ModelMessage>, 'logicalAttemptId'> & {
  readonly logicalAttemptId?: string;
};
const request = (over: Partial<StepInput> = {}): StepInput => ({
  stepId: 'step',
  instructions: 'Be brief.',
  messages: [{ role: 'user', content: 'hi' }],
  exposure: ['plant', 'water'],
  finalOnly: false,
  terminal: 'text',
  ...over,
});
async function open(
  built: ReturnType<typeof lane>,
  signal: AbortSignal = new AbortController().signal,
) {
  const opened: ProposalLaneOpen<ModelMessage, unknown> =
    await openProposalLane(
      'task-1',
      built.recorded,
      built.ports,
      EXECUTOR,
      signal,
    );
  assert.equal(opened.kind, 'owner');
  if (opened.kind !== 'owner') {
    throw new Error('owner expected');
  }
  return opened;
}
const only = <T>(items: readonly T[]): T => {
  assert.equal(items.length, 1);
  return items[0] as T;
};

// ---- the shared mapping helper -------------------------------------------------------------------------------
test('quantityFromUsage maps only present finite SDK usage; absent is never zero', () => {
  assert.deepEqual(quantityFromUsage({ totalTokens: 7 }), {
    state: 'known',
    value: 7,
  });
  assert.deepEqual(
    quantityFromUsage({ totalTokens: 0, raw: { total_tokens: 0 } }),
    {
      state: 'known',
      value: 0,
    },
  );
  // A bare zero with no raw provider usage and no detail is the adapter's default for an omitted block.
  assert.deepEqual(quantityFromUsage({ totalTokens: 0 }), { state: 'absent' });
  assert.deepEqual(
    quantityFromUsage({
      totalTokens: 0,
      inputTokenDetails: { noCacheTokens: 0 },
    }),
    {
      state: 'known',
      value: 0,
    },
  );
  assert.deepEqual(quantityFromUsage({ totalTokens: undefined }), {
    state: 'absent',
  });
  assert.deepEqual(quantityFromUsage(undefined), { state: 'absent' });
  for (const bad of [Number.NaN, Infinity, -1, 1.5, 2 ** 60]) {
    assert.deepEqual(quantityFromUsage({ totalTokens: bad }), {
      state: 'unresolved',
    });
  }
  assert.deepEqual(costFromMetadata(undefined), { state: 'absent' });
  assert.deepEqual(costFromMetadata({ openrouter: { usage: {} } }), {
    state: 'absent',
  });
  assert.deepEqual(costFromMetadata({ openrouter: { usage: { cost: 0 } } }), {
    state: 'known',
    value: '0',
  });
  assert.deepEqual(costFromMetadata({ openrouter: { usage: { cost: -1 } } }), {
    state: 'unresolved',
  });
});

// ---- wire, proposals and the exact JSON ----------------------------------------------------------------------
test('schema-only tools: exact JSON wire, one POST, proposals carry the native responseMessages', async () => {
  const wire = openRouter([
    () => toolCalls(['call-1', 'plant', '{"species":"oak"}']),
  ]);
  const built = lane(wire.model);
  const owner = await open(built);
  const observation = await owner.step(request({ exposure: ['plant'] }));
  assert.equal(wire.posts(), 1);
  assert.equal(wire.remaining(), 0);
  assert.equal(wire.urls[0], `${BASE}/chat/completions`);
  assert.deepEqual(wire.bodies[0], WIRE_TOOLS);
  assert.equal(observation.kind, 'proposals');
  if (observation.kind !== 'proposals') {
    return;
  }
  assert.deepEqual(observation.calls, [
    { toolCallId: 'call-1', toolName: 'plant', input: { species: 'oak' } },
  ]);
  // The native assistant message, byte for byte as the SDK produced it (JSON view drops undefined members).
  assert.deepEqual(JSON.parse(JSON.stringify(observation.responseMessages)), [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'plant',
          input: { species: 'oak' },
          providerOptions: { openrouter: { reasoning_details: [] } },
        },
      ],
    },
  ]);
  const settled = only(built.log.settles).observation;
  assert.deepEqual(settled.quantity, { state: 'known', value: 7 });
  assert.deepEqual(settled.cost, { state: 'known', value: '0.000123' });
  assert.equal(await owner.close(), 'closed');
});
const WIRE_TOOLS: Json = {
  model: MODEL,
  messages: [
    { role: 'system', content: [{ type: 'text', text: 'Be brief.' }] },
    { role: 'user', content: 'hi' },
  ],
  usage: { include: true },
  provider: ROUTING,
  tools: [
    {
      type: 'function',
      function: {
        name: 'plant',
        description: 'Plant a tree.',
        parameters: {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          properties: {
            species: { type: 'string', minLength: 1, maxLength: 32 },
          },
          required: ['species'],
          additionalProperties: false,
        },
      },
    },
  ],
  tool_choice: 'auto',
};

test('two exposed tools both serialize as native function tools with tool_choice auto', async () => {
  const wire = openRouter([() => completion('ok')]);
  const owner = await open(lane(wire.model));
  await owner.step(request());
  const body = wire.bodies[0] as Json;
  assert.deepEqual(
    (body['tools'] as Json[]).map((t) => t['function']['name']),
    ['plant', 'water'],
  );
  assert.ok(
    (body['tools'] as Json[]).every(
      (t) => !('execute' in t) && !('execute' in t['function']),
    ),
  );
  assert.equal(body['tool_choice'], 'auto');
});

test('final-only step: toolChoice none, no tools key natively and on the wire', async () => {
  const wire = openRouter([() => completion('done')]);
  const built = lane(wire.model);
  const owner = await open(built);
  const observation = await owner.step(
    request({ finalOnly: true, exposure: [] }),
  );
  assert.equal(observation.kind, 'answer');
  const sent = only(built.log.requests);
  assert.equal(sent.toolChoice, 'none');
  assert.equal('tools' in sent, false);
  assert.equal('output' in sent, false);
  const body = wire.bodies[0] as Json;
  assert.equal('tools' in body, false);
  assert.equal(wire.posts(), 1);
});

test('final-only step: a provider tool call is an SDK ToolChoiceViolationError, so unknown and sticky, one POST', async () => {
  const wire = openRouter([
    () => toolCalls(['call-1', 'plant', '{"species":"oak"}']),
  ]);
  const built = lane(wire.model);
  const owner = await open(built);
  const observation = await owner.step(
    request({ finalOnly: true, exposure: [] }),
  );
  // The SDK throws before the lane sees a call, and a thrown error carries no usage: absent, never zero.
  // (The lane's own `final-only-proposal` refusal is reachable only with a fake native result, in the unit suite.)
  assert.deepEqual(observation, { kind: 'unknown', code: 'quantity-invalid' });
  assert.equal(wire.posts(), 1);
  assert.equal(built.log.invokes, 1);
  assert.deepEqual(only(built.log.settles).observation.quantity, {
    state: 'absent',
  });
  assert.deepEqual(
    await owner.step(request({ finalOnly: true, exposure: [] })),
    {
      kind: 'refused',
      code: 'bind-sticky-stop',
    },
  );
  assert.equal(wire.posts(), 1);
});

// ---- complete mode wire ------------------------------------------------------------------------------------
test('complete mode: native messages plus instructions reach the wire in order', async () => {
  const wire = openRouter([() => completion('answer')]);
  const owner = await open(lane(wire.model));
  const observation = await owner.step(
    request({
      instructions: 'You are the tester.',
      messages: [
        { role: 'user', content: 'first' },
        { role: 'assistant', content: 'second' },
        { role: 'user', content: 'third' },
      ],
    }),
  );
  assert.equal(observation.kind, 'answer');
  assert.equal(wire.posts(), 1);
  assert.deepEqual((wire.bodies[0] as Json)['messages'], [
    {
      role: 'system',
      content: [{ type: 'text', text: 'You are the tester.' }],
    },
    { role: 'user', content: 'first' },
    { role: 'assistant', content: 'second' },
    { role: 'user', content: 'third' },
  ]);
});

test('a replayed history with an error-json tool result is the native tool-message pairing', async () => {
  const wire = openRouter([() => completion('recovered')]);
  const owner = await open(lane(wire.model));
  const observation = await owner.step(
    request({
      messages: [
        { role: 'user', content: 'plant it' },
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'plant',
              input: { species: 'oak' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'plant',
              output: { type: 'error-json', value: { code: 'denied' } },
            },
          ],
        },
      ],
    }),
  );
  assert.equal(observation.kind, 'answer');
  assert.equal(wire.posts(), 1);
  assert.deepEqual((wire.bodies[0] as Json)['messages'], WIRE_REPLAY);
});
const WIRE_REPLAY: Json[] = [
  { role: 'system', content: [{ type: 'text', text: 'Be brief.' }] },
  { role: 'user', content: 'plant it' },
  {
    role: 'assistant',
    content: null,
    tool_calls: [
      {
        id: 'call-1',
        type: 'function',
        function: { name: 'plant', arguments: '{"species":"oak"}' },
      },
    ],
  },
  {
    role: 'tool',
    tool_call_id: 'call-1',
    content: '{"code":"denied"}',
    name: 'plant',
  },
];

test('an image URL part is not downloaded: the sentinel and the fixture stay untouched', async () => {
  const wire = openRouter([() => completion('seen')]);
  const owner = await open(lane(wire.model));
  const observation = await owner.step(
    request({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'look' },
            {
              type: 'image',
              image: new URL('https://example.invalid/tree.png'),
            },
          ],
        },
      ],
    }),
  );
  assert.equal(observation.kind, 'answer');
  assert.equal(wire.posts(), 1);
});

// ---- structured terminal -------------------------------------------------------------------------------------
test('structured terminal valid: Output.object with Zod yields the parsed object and one POST', async () => {
  const wire = openRouter([() => completion('{"name":"oak"}')]);
  const built = lane(wire.model);
  const owner = await open(built);
  const observation = await owner.step(
    request({ finalOnly: true, terminal: 'object', exposure: [] }),
  );
  assert.equal(observation.kind, 'answer');
  if (observation.kind !== 'answer') {
    return;
  }
  assert.deepEqual(observation.object, { name: 'oak' });
  assert.equal(wire.posts(), 1);
  const body = wire.bodies[0] as Json;
  assert.equal('tools' in body, false);
  assert.equal(body['response_format']['type'], 'json_schema');
  assert.equal(only(built.log.requests).output, treeOutput);
});

test('structured terminal invalid: schema mismatch and malformed JSON fail with one POST, no repair', async () => {
  for (const content of [
    '{"name":""}',
    '{"name":"oak","extra":1}',
    'not json',
  ]) {
    const wire = openRouter([() => completion(content)]);
    const built = lane(wire.model);
    const owner = await open(built);
    const observation = await owner.step(
      request({ finalOnly: true, terminal: 'object', exposure: [] }),
    );
    assert.deepEqual(
      observation,
      { kind: 'failed', code: 'native-error' },
      content,
    );
    assert.equal(wire.posts(), 1, content);
    // The charge the SDK itself reported still reaches settlement before the failure is returned.
    const settled = only(built.log.settles).observation;
    assert.equal(settled.result, 'error');
    assert.deepEqual(settled.quantity, { state: 'known', value: 7 });
    assert.equal(built.state.sticky, undefined);
  }
});

// ---- classification over the native result -------------------------------------------------------------------
test('unknown tool name and unparsable arguments are rejected with one POST and no SDK repair', async () => {
  for (const [name, args] of [
    ['grow', '{"species":"oak"}'],
    ['plant', '{"species":'],
    ['plant', '{"species":"oak","extra":true}'],
  ] as const) {
    const wire = openRouter([() => toolCalls(['call-1', name, args])]);
    const owner = await open(lane(wire.model));
    const observation = await owner.step(request({ exposure: ['plant'] }));
    assert.equal(observation.kind, 'failed', `${name} ${args}`);
    assert.equal(wire.posts(), 1);
  }
});

test('duplicate provider call ids: the SDK makes the ids unique before the lane, one POST', async () => {
  const wire = openRouter([
    () =>
      toolCalls(
        ['call-1', 'plant', '{"species":"oak"}'],
        ['call-1', 'water', '{"litres":2}'],
      ),
  ]);
  const owner = await open(lane(wire.model));
  const observation = await owner.step(request());
  assert.equal(observation.kind, 'proposals');
  if (observation.kind !== 'proposals') {
    return;
  }
  assert.equal(
    new Set(observation.calls.map((call) => call.toolCallId)).size,
    2,
  );
  assert.equal(observation.calls[0]?.toolCallId, 'call-1');
  assert.equal(observation.responseMessages.length, 1);
  assert.equal(wire.posts(), 1);
});

test('two proposals in one step keep both native tool calls and call ids', async () => {
  const wire = openRouter([
    () =>
      toolCalls(
        ['call-1', 'plant', '{"species":"oak"}'],
        ['call-2', 'water', '{"litres":2}'],
      ),
  ]);
  const owner = await open(lane(wire.model));
  const observation = await owner.step(request());
  assert.equal(observation.kind, 'proposals');
  if (observation.kind !== 'proposals') {
    return;
  }
  assert.deepEqual(
    observation.calls.map((call) => call.toolCallId),
    ['call-1', 'call-2'],
  );
  assert.equal(wire.posts(), 1);
});

test('unknown, error, length and content-filter finishes classify as failed over the real adapter', async () => {
  for (const finish of [
    'length',
    'content_filter',
    'error',
    'something-unmapped',
  ]) {
    const wire = openRouter([() => completion('partial', finish)]);
    const built = lane(wire.model);
    const owner = await open(built);
    const observation = await owner.step(request());
    assert.deepEqual(
      observation,
      { kind: 'failed', code: 'unexpected-finish' },
      finish,
    );
    assert.equal(wire.posts(), 1, finish);
    assert.deepEqual(only(built.log.settles).observation.quantity, {
      state: 'known',
      value: 7,
    });
  }
});

test('unknown and error finishes over the independent typed V4 model', async () => {
  for (const [finish, raw] of [
    ['error', 'error'],
    ['other', 'unknown'],
  ] as const) {
    const fake = v4Model({
      content: [{ type: 'text', text: 'x' }],
      finish,
      raw,
    });
    const built = lane(fake.model);
    const owner = await open(built);
    const observation = await owner.step(request());
    assert.deepEqual(
      observation,
      { kind: 'failed', code: 'unexpected-finish' },
      finish,
    );
    assert.equal(fake.counts.doGenerate, 1);
    assert.equal(fake.counts.doStream, 0);
  }
});

test('the typed V4 model gets schema-only tools, toolChoice auto and one doGenerate per step', async () => {
  const fake = v4Model({
    content: [
      {
        type: 'tool-call',
        toolCallId: 'c1',
        toolName: 'water',
        input: JSON.stringify({ litres: 3 }),
      },
    ],
    finish: 'tool-calls',
  });
  const built = lane(fake.model);
  const owner = await open(built);
  const observation = await owner.step(request());
  assert.equal(observation.kind, 'proposals');
  assert.equal(fake.counts.doGenerate, 1);
  const options = only(fake.seen);
  assert.deepEqual(options.toolChoice, { type: 'auto' });
  assert.deepEqual(
    (options.tools ?? []).map((t) => t.type === 'function' && t.name),
    ['plant', 'water'],
  );
});

// ---- usage and error mapping, end to end ---------------------------------------------------------------------
test('explicit zero usage is known zero; a missing usage block is absent and ends the lane as unknown', async () => {
  const zero = openRouter([
    () =>
      completion(
        'ok',
        'stop',
        {},
        { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost: 0 },
      ),
  ]);
  const zeroBuilt = lane(zero.model);
  assert.equal((await (await open(zeroBuilt)).step(request())).kind, 'answer');
  assert.deepEqual(only(zeroBuilt.log.settles).observation.quantity, {
    state: 'known',
    value: 0,
  });

  const missing = openRouter([
    () => completion('ok', 'stop', {}, null),
    () => completion('again'),
  ]);
  const built = lane(missing.model);
  const owner = await open(built);
  assert.deepEqual(await owner.step(request()), {
    kind: 'unknown',
    code: 'quantity-invalid',
  });
  const observed = only(built.log.settles).observation;
  assert.deepEqual(observed.quantity, { state: 'absent' });
  assert.equal(observed.stop, 'quantity-invalid');
  // Sticky: the next step is refused locally with zero POSTs.
  assert.deepEqual(await owner.step(request()), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(missing.posts(), 1);
});

test('typed V4 usage with an undefined total is absent end to end, never zero', async () => {
  const fake = v4Model({
    content: [{ type: 'text', text: 'x' }],
    usage: v4Usage(undefined),
  });
  const built = lane(fake.model);
  const owner = await open(built);
  assert.deepEqual(await owner.step(request()), {
    kind: 'unknown',
    code: 'quantity-invalid',
  });
  assert.deepEqual(only(built.log.settles).observation.quantity, {
    state: 'absent',
  });
  assert.deepEqual(await owner.step(request()), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(fake.counts.doGenerate, 1);
});

test('provider HTTP errors give an absent quantity, one POST, no SDK retry, and a sticky unknown', async () => {
  for (const status of [400, 429, 500, 503]) {
    const wire = openRouter([
      () =>
        jsonResponse(
          { error: { message: 'fixture failure', code: status } },
          status,
        ),
      () => completion('should never be requested'),
    ]);
    const built = lane(wire.model);
    const owner = await open(built);
    assert.deepEqual(
      await owner.step(request()),
      { kind: 'unknown', code: 'quantity-invalid' },
      String(status),
    );
    assert.equal(wire.posts(), 1, `no SDK retry on ${status}`);
    assert.equal(wire.remaining(), 1);
    const observed = only(built.log.settles).observation;
    assert.deepEqual(observed.quantity, { state: 'absent' });
    assert.deepEqual(observed.cost, { state: 'absent' });
    assert.equal(observed.result, 'error');
    assert.deepEqual(await owner.step(request()), {
      kind: 'refused',
      code: 'bind-sticky-stop',
    });
    assert.equal(wire.posts(), 1);
  }
});

test('a transient classification after authorization is never resent by the lane or the SDK', async () => {
  const wire = openRouter([
    () => jsonResponse({ error: { message: 'busy', code: 429 } }, 429),
    () => completion('never'),
  ]);
  const built = lane(wire.model);
  const owner = await open(built);
  await owner.step(request());
  assert.equal(wire.posts(), 1);
  assert.equal(built.log.invokes, 1);
  assert.equal(built.log.authorizes, 1);
});

// ---- abort and deadline over the real adapter ----------------------------------------------------------------
test('abort mid-request: exactly one POST, the request signal aborts, outcome classified and sticky', async () => {
  const wire = openRouter([hang, () => completion('never')]);
  const built = lane(wire.model);
  const caller = new AbortController();
  const owner = await open(built, caller.signal);
  const pending = owner.step(request());
  await waitFor(() => wire.posts() === 1, 'the POST reached the fixture');
  caller.abort();
  const observation = await pending;
  assert.deepEqual(observation, { kind: 'unknown', code: 'quantity-invalid' });
  assert.equal(wire.posts(), 1);
  const observed = only(built.log.settles).observation;
  assert.equal(observed.code, 'caller-abort');
  assert.equal(observed.result, 'interrupted');
  assert.deepEqual(observed.quantity, { state: 'absent' });
  assert.equal(observed.stop, 'caller-abort');
  assert.deepEqual(await owner.step(request()), {
    kind: 'cancelled',
    code: 'caller-abort',
  });
  assert.equal(wire.posts(), 1);
});

test('attempt-cap expiry mid-request: one POST, the request is aborted, settled before the outcome', async () => {
  const wire = openRouter([hang]);
  const built = lane(wire.model, { policy: { attemptCapMs: 150 } });
  const owner = await open(built);
  const observation = await owner.step(request());
  assert.deepEqual(observation, { kind: 'unknown', code: 'quantity-invalid' });
  assert.equal(wire.posts(), 1);
  const observed = only(built.log.settles).observation;
  assert.equal(observed.code, 'attempt-timeout');
  assert.equal(observed.result, 'interrupted');
  assert.deepEqual(observed.quantity, { state: 'absent' });
});

test('deadline expiry mid-request: one POST, classified deadline-exhausted, settled before the outcome', async () => {
  const wire = openRouter([hang]);
  const built = lane(wire.model, {
    policy: { deadlineAt: Date.now() + 400, marginMs: 50 },
  });
  const owner = await open(built);
  const observation = await owner.step(request());
  assert.deepEqual(observation, { kind: 'unknown', code: 'quantity-invalid' });
  assert.equal(wire.posts(), 1);
  const observed = only(built.log.settles).observation;
  // The attempt budget is the remaining deadline minus the margin, so the timer boundary may be labelled either
  // way; both are the lane's classified deadline family, interrupted and sticky.
  assert.match(observed.code, /^(deadline-exhausted|attempt-timeout)$/);
  assert.equal(observed.result, 'interrupted');
  assert.equal(observed.stop, observed.code);
});

// ---- lost settlement ACK, modeled ---------------------------------------------------------------------------
test('ack-unknown from the disposition port: unknown, sticky, one POST, no second POST', async () => {
  const wire = openRouter([
    () => completion('answer'),
    () => completion('never'),
  ]);
  const built = lane(wire.model, {
    settle: (_attempt, observation) =>
      observation.sent ? { kind: 'ack-unknown' } : undefined,
  });
  const owner = await open(built);
  assert.deepEqual(await owner.step(request()), {
    kind: 'unknown',
    code: 'settlement-ack-unknown',
  });
  assert.equal(wire.posts(), 1);
  assert.deepEqual(await owner.step(request()), {
    kind: 'refused',
    code: 'bind-sticky-stop',
  });
  assert.equal(wire.posts(), 1);
  assert.equal(built.log.invokes, 1);
});

// ---- several logical steps on one owner ---------------------------------------------------------------------
test('two distinct admitted steps on one owner each make exactly one POST with monotonic ordinals', async () => {
  const wire = openRouter([
    () => toolCalls(['call-1', 'plant', '{"species":"oak"}']),
    () => completion('all planted'),
  ]);
  const built = lane(wire.model);
  const owner = await open(built);
  const first = await owner.step(request({ stepId: 's1' }));
  assert.equal(first.kind, 'proposals');
  assert.equal(wire.posts(), 1);
  const second = await owner.step(
    request({ stepId: 's2', finalOnly: true, exposure: [] }),
  );
  assert.equal(second.kind, 'answer');
  assert.equal(wire.posts(), 2);
  assert.deepEqual(
    built.log.settles.map((s) => [
      s.attempt.logicalOrdinal,
      s.attempt.physicalOrdinal,
    ]),
    [
      [1, 1],
      [2, 2],
    ],
  );
  assert.equal(built.state.quantity, 14);
  assert.equal(await owner.close(), 'closed');
  assert.equal(await owner.close(), 'refused');
  assert.deepEqual(built.log.closes, ['closed']);
});

test('the durable entry on a different Run is refused before any POST', async () => {
  const wire = openRouter([() => completion('never')]);
  const built = lane(wire.model);
  const observation = await stepOperation(
    'op-1',
    { ...EXECUTOR, runId: 'run-2' },
    { ...request(), logicalAttemptId: 'a1' },
    built.ports,
    new AbortController().signal,
  );
  assert.deepEqual(observation, { kind: 'refused', code: 'bind-executor' });
  assert.equal(wire.posts(), 0);
  assert.equal(built.log.invokes, 0);
});
