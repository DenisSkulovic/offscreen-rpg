// Specification tests of the prepared native step (MOD-35, MOD-36), over the real transport and AI SDK adapter
// against the synthetic provider. Nothing here reaches a network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  answer,
  BOUNDS,
  call,
  CAPS,
  completion,
  exchanges,
  GENERATION_ID,
  KEY,
  MODEL,
  must,
  posts,
  reads,
  record,
  ROUTING,
} from '../fixtures/provider.ts';
import { Output, tool, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  createStepInvoker,
  createTransport,
} from '../../dist/execution/index.js';
import type {
  InvokeContext,
  StepOutcome,
  StepRequest,
} from '../../dist/execution/index.js';

const invoker = createStepInvoker({
  transport: await createTransport({
    kind: 'live',
    ...BOUNDS,
    apiKey: KEY,
  }),
  model: MODEL,
  routing: ROUTING,
  caps: CAPS,
  cleanupMs: 300,
});
const tools: ToolSet = {
  submit: tool({
    description: 'Submit.',
    inputSchema: z.strictObject({ id: z.string() }),
  }),
};
const object = Output.object({ schema: z.strictObject({ label: z.string() }) });
const request = (over: Partial<StepRequest> = {}): StepRequest => ({
  instructions: 'Be brief.',
  messages: [{ role: 'user', content: 'hello' }],
  toolChoice: 'auto',
  tools,
  maxOutputTokens: 512,
  abortSignal: new AbortController().signal,
  ...over,
});
const objectRequest = (): StepRequest => {
  const { tools: _offered, ...rest } = request({
    toolChoice: 'none',
    output: object,
  });
  return rest;
};
const context = (over: Partial<InvokeContext> = {}): InvokeContext => ({
  deadlineAt: Date.now() + 10_000,
  consume: () => true,
  ...over,
});
const toolCall = (name: string, args: string) =>
  completion(null, {
    finish: 'tool_calls',
    message: { tool_calls: [call('c1', name, args)] },
  });
const QUALIFIED = {
  qualified: true,
  amount: '0.000123',
  tokens: { input: 4, output: 3 },
  effectIds: [GENERATION_ID],
  usage: { input: 4, output: 3 },
};
/** The evidence apart from the finish reason, which follows each case's answer (MOD-41). */
const factsOf = (evidence: object | undefined) => {
  assert.ok(evidence !== undefined);
  return Object.fromEntries(
    Object.entries(evidence).filter(([key]) => key !== 'finishReason'),
  );
};

test('MOD-35: the answer, object and tool-call terminals each make one send and keep the admitted options', async () => {
  answer(() => completion('hello there'));
  const text = await invoker.invoke(request(), context());
  assert.ok(
    text.result.kind === 'answer' && text.result.text === 'hello there',
  );

  answer(() => completion('{"label":"ok"}'));
  const obj = await invoker.invoke(objectRequest(), context());
  assert.ok(obj.result.kind === 'answer');
  assert.deepEqual(obj.result.object, { label: 'ok' });

  answer(() => toolCall('submit', '{"id":"a"}'));
  const proposed = await invoker.invoke(request(), context());
  assert.ok(proposed.result.kind === 'proposals');
  assert.equal(proposed.result.calls[0]?.toolName, 'submit');
  const wire = z
    .object({ max_tokens: z.unknown(), tool_choice: z.unknown() })
    .parse(
      JSON.parse(Buffer.from(must(posts()[0], 'the post').body).toString()),
    );
  assert.equal(wire.max_tokens, 512);
  assert.equal(wire.tool_choice, 'auto');
  assert.equal(posts().length, 1);
});

test('MOD-35: a result that does not validate is not an output, and does not stop the step from carrying its evidence', async () => {
  answer(() => completion('{"label":7}'));
  const bad = await invoker.invoke(objectRequest(), context());
  assert.equal(bad.result.kind, 'failed');
  assert.ok(bad.possiblySent);
  assert.deepEqual(factsOf(bad.evidence), QUALIFIED);
  assert.equal(posts().length, 1);
});

test('MOD-35: a cutoff or an abort before the send is never sent, never asks the permit and carries no evidence', async () => {
  answer(() => completion('hello'));
  let asked = 0;
  const consume = () => ((asked += 1), true);
  const late = await invoker.invoke(
    request(),
    context({ consume, deadlineAt: Date.now() - 1 }),
  );
  const controller = new AbortController();
  controller.abort();
  const cancelled = await invoker.invoke(
    request({ abortSignal: controller.signal }),
    context({ consume }),
  );
  for (const outcome of [late, cancelled]) {
    assert.equal(outcome.possiblySent, false);
    assert.equal(outcome.evidence, undefined);
  }
  assert.equal(asked, 0);
  assert.equal(exchanges.length, 0);
});

test('MOD-35: the step module graph holds no financial port', () => {
  const root = new URL('../../src/execution/', import.meta.url);
  const seen = new Set<string>();
  const walk = (file: string): void => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    const source = readFileSync(new URL(file, root), 'utf8');
    assert.doesNotMatch(
      source,
      /reserveAttempt|authorizeDispatch|settleAttempt/,
      file,
    );
    for (const [, next] of source.matchAll(/from '\.\/([\w-]+)\.js'/g)) {
      walk(`${String(next)}.ts`);
    }
  };
  walk('step-invoker.ts');
  assert.ok(seen.has('invoke.ts'));
  assert.equal(seen.has('execute-generation.ts'), false);
  assert.equal(seen.has('live-receipt.ts'), false);
});

test('MOD-36: evidence qualifies whether the output is valid, invalid or refused', async () => {
  const cases: [string, () => Promise<Response>, StepRequest, string][] = [
    ['valid answer', () => completion('hello'), request(), 'answer'],
    [
      'invalid object',
      () => completion('{"label":7}'),
      objectRequest(),
      'failed',
    ],
    ['empty answer', () => completion(''), request(), 'failed'],
    ['unknown tool', () => toolCall('nope', '{}'), request(), 'proposals'],
    [
      'invalid input',
      () => toolCall('submit', '{"id":1}'),
      request(),
      'proposals',
    ],
  ];
  for (const [name, respond, req, kind] of cases) {
    answer(respond);
    const outcome = await invoker.invoke(req, context());
    assert.equal(outcome.result.kind, kind, name);
    assert.deepEqual(factsOf(outcome.evidence), QUALIFIED, name);
  }
});

test('MOD-36: evidence that does not qualify says why and keeps what was seen', async () => {
  answer(
    () => completion('hello'),
    () => new Response('', { status: 401 }),
  );
  const refused = await invoker.invoke(request(), context());
  assert.deepEqual(refused.evidence, {
    qualified: false,
    reason:
      refused.evidence?.qualified === false ? refused.evidence.reason : '',
    effectIds: [GENERATION_ID],
    usage: { input: 4, output: 3 },
    finishReason: 'stop',
  });
  assert.equal(reads().length, 1);

  answer(() =>
    completion('hello', { headers: { 'x-generation-id': 'gen-header' } }),
  );
  const conflict = await invoker.invoke(request(), context());
  assert.deepEqual(conflict.evidence, {
    qualified: false,
    reason: 'identity-conflict',
    effectIds: ['gen-header', GENERATION_ID],
    usage: { input: 4, output: 3 },
    finishReason: 'stop',
  });
});

test('MOD-36: a step cancelled after its effect id is seen keeps the id and is not qualified', async () => {
  const controller = new AbortController();
  answer(() => {
    setTimeout(() => {
      controller.abort();
    }, 50);
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(': waiting\n\n'));
      },
    });
    return new Response(body, {
      headers: {
        'content-type': 'text/event-stream',
        'x-generation-id': GENERATION_ID,
      },
    });
  });
  const outcome = await invoker.invoke(
    request({ abortSignal: controller.signal }),
    context(),
  );
  assert.equal(outcome.result.kind, 'unknown');
  assert.equal(outcome.evidence?.qualified, false);
  assert.deepEqual(outcome.evidence.effectIds, [GENERATION_ID]);
});

test('MOD-36: the outcome carries no financial authority, only plain facts', async () => {
  answer(() => completion('hello'));
  const outcome: StepOutcome = await invoker.invoke(request(), context());
  assert.deepEqual(Object.keys(outcome).sort(), [
    'cleanup',
    'evidence',
    'possiblySent',
    'result',
  ]);
  assert.deepEqual(Object.keys(must(outcome.evidence)).sort(), [
    'amount',
    'effectIds',
    'finishReason',
    'qualified',
    'tokens',
    'usage',
  ]);
  assert.deepEqual(structuredClone(outcome), outcome);
});

test('MOD-25: a scripted step gets its charge from its script and makes no provider request', async () => {
  const requested: string[] = [];
  const scripted = createStepInvoker({
    transport: await createTransport({
      kind: 'scripted',
      ...BOUNDS,
      script: () => completion('hello'),
      generation: (id) => {
        requested.push(id);
        return record({}, '0.000123000');
      },
    }),
    model: MODEL,
    routing: ROUTING,
    caps: CAPS,
    cleanupMs: 300,
  });
  answer(() => {
    throw new Error('the provider must not be reached');
  });
  const outcome = await scripted.invoke(request(), context());
  assert.equal(outcome.result.kind, 'answer');
  assert.ok(outcome.evidence?.qualified);
  assert.equal(outcome.evidence.amount, '0.000123000');
  assert.deepEqual(requested, [GENERATION_ID]);
  assert.equal(exchanges.length, 0);
});
