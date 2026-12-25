import { createHash } from 'node:crypto';
import { expect, test, vi } from 'vitest';
import * as cases from '../../../test/fixtures/invocation-cases.js';
import * as given from '../../../test/fixtures/invocation.js';
import * as provider from '../../../test/fixtures/provider.js';
import { providerClient, stepRequest } from '../../../test/fixtures/step.js';
import { StepInvocationService } from './step-invocation.service.js';
import type { InvokeContext, StepTimeout } from './step.types.js';

const { abortable, CLEANUP_MS, makeContext, pass, settle, STATED, STEP_MS } =
  given;
const { CANCELLED, COMPLETED, LATE, UNSENT, UNTOLD } = given;
const { answer, CAPS, completion, exchanges, GENERATION_ID, posts } = provider;
type Client = ConstructorParameters<typeof StepInvocationService>[0];

function setupOver(client: Client, caps = CAPS, timeout?: StepTimeout) {
  given.stopTime();
  const { clock } = given;
  return {
    stepInvocationService: new StepInvocationService(
      client,
      caps,
      CLEANUP_MS,
      clock,
      timeout,
    ),
  };
}

/** The service over the real provider client and adapter, whose provider answers with `reply`. */
function setup(reply: Parameters<typeof answer>[0], caps = CAPS) {
  answer(reply);
  return setupOver(providerClient(), caps);
}

/** The service over one scripted stream. */
function setupStream(...stream: Parameters<typeof given.scriptedClient>) {
  const client = given.scriptedClient(...stream);
  return { ...setupOver(client, CAPS, { chunkMs: 9 }), opened: client.opened };
}

/** Runs one step with ports that permit it, unless the case says otherwise. */
async function invoke(
  { stepInvocationService }: ReturnType<typeof setup>,
  request = stepRequest(),
  over: Partial<InvokeContext> = {},
) {
  return await stepInvocationService.invoke(request, makeContext(over));
}

test('MOD-7 MOD-44 MOD-47 MOD-89 the prepared wire is the bytes the permit sees and the provider gets, with their digest and size, and preparing it sends nothing', async () => {
  const { stepInvocationService } = setup(() => completion('hello'));
  const permit = given.makePermit();

  const wire = await stepInvocationService.prepareWire(stepRequest());
  const sentByPreparing = exchanges.length;
  await stepInvocationService.invoke(stepRequest(), makeContext(permit));

  expect(sentByPreparing).toBe(0);
  expect(permit.asked).toStrictEqual([wire.bytes]);
  expect(posts().map(({ body }) => body)).toStrictEqual([wire.bytes]);
  expect(wire.sha256).toBe(
    createHash('sha256').update(wire.bytes).digest('hex'),
  );
  expect(wire.size).toBe(wire.bytes.byteLength);
});

test('MOD-79 the service offers exactly prepareWire and invoke, beside its two private steps', () => {
  const methods = Object.getOwnPropertyNames(StepInvocationService.prototype);

  expect(methods.toSorted()).toStrictEqual([
    'constructor',
    'invoke',
    'invokeNative',
    'prepareWire',
    'sendOnce',
  ]);
});

test('MOD-35 nothing the module reaches names a financial port', () => {
  const root = new URL('../models.module.ts', import.meta.url);

  const sources = cases.readModuleGraph(root);

  expect([...sources.keys()]).toStrictEqual(
    expect.arrayContaining([
      new URL('step-invocation.service.ts', import.meta.url).href,
      new URL('step-outcome.rules.ts', import.meta.url).href,
    ]),
  );
  expect([...sources.values()].join('\n')).not.toMatch(
    /reserveAttempt|authorizeDispatch|settleAttempt/u,
  );
});

test.each(cases.UNTOLD_REPLIES)(
  'MOD-11 MOD-113 MOD-116 MOD-123 MOD-169 a reply $given is sent for once, is unknown and states no finish reason, and nothing is logged',
  async ({ respond }) => {
    const logged = given.muteConsole();

    const outcome = await invoke(setup(respond));

    expect(outcome).toMatchObject({ result: UNTOLD, possiblySent: true });
    expect(outcome.evidence).not.toHaveProperty('finishReason');
    expect(posts()).toHaveLength(1);
    expect(logged()).toStrictEqual([]);
  },
);

test('MOD-12 MOD-21 MOD-37 MOD-60 MOD-71 MOD-76 MOD-88 an answer is its text with the counts and facts the reply stated and no authority, and no record is read', async () => {
  const text = {
    type: 'text',
    text: 'hello there',
    providerOptions: undefined,
  };

  const outcome = await invoke(setup(() => completion('hello there')));

  expect(outcome).toStrictEqual({
    result: {
      kind: 'answer',
      text: 'hello there',
      responseMessages: [{ role: 'assistant', content: [text] }],
      usage: { inputTokens: 4, outputTokens: 3 },
    },
    possiblySent: true,
    evidence: { ...STATED, finishReason: 'stop' },
    cleanup: 'confirmed',
  });
  expect(exchanges.map(({ method }) => method)).toStrictEqual(['POST']);
});

test.each(cases.ACCEPTED)(
  'MOD-13 MOD-36 MOD-51 MOD-54 MOD-98 MOD-99 MOD-104 MOD-172 a reply with $given is accepted as the supplier sent it, with its facts',
  async ({ respond, output, result, finishReason }) => {
    const request = stepRequest(output && { output });

    const outcome = await invoke(setup(respond), request);

    expect(outcome.result).toMatchObject(result);
    expect(outcome.evidence).toStrictEqual({ ...STATED, finishReason });
    expect(posts()).toHaveLength(1);
  },
);

test.each(cases.REJECTED)(
  'MOD-14 MOD-36 MOD-52 MOD-55 MOD-105 MOD-106 MOD-109 MOD-123 MOD-175 a reply $given is not accepted, as $result.code, and keeps its facts',
  async ({ respond, request, result, finishReason }) => {
    const outcome = await invoke(setup(respond), request);

    expect(outcome).toStrictEqual({
      result,
      possiblySent: true,
      evidence: { ...STATED, finishReason },
      cleanup: 'confirmed',
    });
    expect(posts()).toHaveLength(1);
  },
);

test.each(cases.STOPPED)(
  'MOD-57 MOD-110 a step $step when it is asked for is $result.kind, asks no permit and sends nothing',
  async ({ request, deadlineAt, result }) => {
    const permit = given.makePermit();
    const service = setup(() => completion('hello'));

    const outcome = await invoke(service, request, { ...permit, deadlineAt });

    expect(outcome).toStrictEqual({ result, ...UNSENT });
    expect(permit.asked).toStrictEqual([]);
    expect(exchanges).toStrictEqual([]);
  },
);

test.each(cases.REFUSALS)(
  'MOD-17 MOD-43 MOD-114 a permit answered with $permit is refused, and the request is proven unsent',
  async ({ permit }) => {
    const { stepInvocationService } = setup(() => completion('x'));
    const context = Object.assign(makeContext(), { consume: () => permit });

    const outcome = await stepInvocationService.invoke(stepRequest(), context);

    expect(outcome).toStrictEqual({
      result: { kind: 'refused', code: 'permit_refused' },
      ...UNSENT,
    });
    expect(exchanges).toStrictEqual([]);
  },
);

test.each(cases.UNASKED)(
  'MOD-17 MOD-110 MOD-111 MOD-114 a native call that ends $ended without asking the permit is $result.kind as $result.code, proven unsent',
  async ({ end, result }) => {
    const { abort, request } = abortable();
    const play = (played: given.Played) => {
      end(abort);
      return given.answered(played);
    };

    const outcome = await invoke(setupStream(play, { asks: false }), request);

    expect(outcome).toStrictEqual({ result, ...UNSENT });
  },
);

test.each(cases.USAGES)(
  'MOD-19 MOD-59 MOD-117 MOD-118 MOD-122 a complete reply with the usage $usage is accepted with the counts $counts and no cost',
  async ({ usage, counts }) => {
    const service = setup(() => completion('hello', { usage }));

    const { result, evidence } = await invoke(service);

    expect(result.kind).toBe('answer');
    expect(evidence).toStrictEqual({
      effectIds: [GENERATION_ID],
      usage: counts,
      finishReason: 'stop',
    });
  },
);

test.each([
  { header: GENERATION_ID, listed: [GENERATION_ID] },
  { header: 'gen-header', listed: ['gen-header', GENERATION_ID] },
])(
  'MOD-20 MOD-60 MOD-61 MOD-119 MOD-120 the header id $header is reported once and before any text, and the evidence lists $listed',
  async ({ header, listed }) => {
    const { events, ports } = given.makeEvents();
    const headers = { 'x-generation-id': header };
    const service = setup(() => completion('hello', { headers }));

    const { evidence } = await invoke(service, stepRequest(), ports);
    await settle();

    expect(events).toStrictEqual([`id:${header}`, 'text:hello']);
    expect(evidence?.effectIds).toStrictEqual(listed);
  },
);

test.each(cases.FAILING_PORTS)(
  'MOD-62 MOD-85 MOD-129 a $port neither changes nor delays the step',
  async ({ ports }) => {
    const service = setup(() => completion('hello'));

    const outcome = await invoke(service, stepRequest(), ports);

    expect(outcome).toMatchObject({
      result: { kind: 'answer', text: 'hello' },
      evidence: { ...STATED, finishReason: 'stop' },
      cleanup: 'confirmed',
    });
    expect(posts()).toHaveLength(1);
  },
);

test('MOD-21 MOD-121 MOD-123 a refused response states its status, and no finish reason', async () => {
  const { evidence } = await invoke(setup(() => given.failedWith(429)));

  expect(evidence).toStrictEqual({ status: 429, effectIds: [], usage: {} });
});

test('MOD-27 an outcome is plain data without the credential or the prompt', async () => {
  const outcome = await invoke(setup(given.readCall));

  const text = JSON.stringify(outcome);
  expect(structuredClone(outcome)).toStrictEqual(outcome);
  expect(text).toContain('read_record');
  expect(text).not.toContain(provider.KEY);
  expect(text).not.toContain('Be brief.');
});

test.each(cases.CAPPED)(
  'MOD-29 MOD-125 a reply under the caps changed by $cap ends as $result.kind, and is sent for once',
  async ({ cap, result }) => {
    const service = setup(given.padded, { ...given.FITS, ...cap });

    const outcome = await invoke(service);

    expect(outcome.result).toMatchObject(result);
    expect(posts()).toHaveLength(1);
  },
);

test('MOD-126 the configured stall bounds go with the one stream', async () => {
  const service = setupStream(given.answered);

  await invoke(service);

  expect(service.opened).toStrictEqual([{ chunkMs: 9 }]);
});

test('MOD-11 MOD-115 a native call that throws is unknown and possibly sent, and is not made again', async () => {
  const service = setupStream(() => {
    throw new Error('x');
  });

  const { result, possiblySent } = await invoke(service);

  expect(result).toStrictEqual({ kind: 'unknown', code: 'native_threw' });
  expect(possiblySent).toBe(true);
  expect(service.opened).toHaveLength(1);
});

test('MOD-168 a stream that fails after its reply was complete is a failure that keeps what the reply stated', async () => {
  const outcome = await invoke(setupStream(given.brokenAfterReply));

  expect(outcome).toStrictEqual({
    result: { kind: 'failed', code: 'native_error' },
    possiblySent: true,
    evidence: COMPLETED,
    cleanup: 'confirmed',
  });
});

test('MOD-56 MOD-58 a step runs until its deadline, and an answer completed by that stop is a failure', async () => {
  const pending = invoke(setupStream(given.answeredOnStop));

  const { early, outcome } = await given.endAfter(pending, STEP_MS);

  expect(early).toBe(false);
  expect(outcome).toMatchObject({ result: LATE, evidence: COMPLETED });
});

test.each([{ lateMs: 0 }, { lateMs: STEP_MS }])(
  'MOD-16 MOD-58 MOD-112 a step aborted, and then $lateMs ms on, is cancelled though its answer was completed',
  async ({ lateMs }) => {
    const { abort, request } = abortable();

    const pending = invoke(setupStream(given.answeredOnStop), request);
    await settle();
    abort();
    vi.advanceTimersByTime(lateMs);

    await expect(pending).resolves.toMatchObject({
      result: CANCELLED,
      evidence: COMPLETED,
    });
  },
);

test('MOD-58 a reply that arrives after the deadline is not accepted, nor sent for again', async () => {
  const { reply, arrive } = given.makeLateReply();

  const pending = invoke(setup(reply));
  await pass(STEP_MS);
  arrive(await completion('too late'));
  await pass(CLEANUP_MS);

  await expect(pending).resolves.toMatchObject({
    result: UNTOLD,
    possiblySent: true,
  });
  expect(posts()).toHaveLength(1);
});

test('MOD-30 MOD-36 MOD-113 MOD-116 a step aborted in the stream is over within the cleanup bound though its body never acknowledges, unknown and possibly sent, and keeps the id seen', async () => {
  const { abort, request } = abortable();
  const reply = () => given.stalledWithId('gen-header', abort);

  const pending = invoke(setup(reply), request);
  await pass(CLEANUP_MS);

  await expect(pending).resolves.toMatchObject({
    result: UNTOLD,
    possiblySent: true,
    evidence: { effectIds: ['gen-header'] },
  });
});

test('MOD-30 MOD-115 a stopped native call that never ends is unknown at the cleanup bound and not before', async () => {
  const { abort, request } = abortable();
  const service = setupStream((played) => {
    abort();
    return given.answered(played);
  });
  const pending = invoke(service, { ...request, output: given.UNPARSED });

  const { early, outcome } = await given.endAfter(pending, CLEANUP_MS);

  expect(early).toBe(false);
  expect(outcome).toMatchObject({
    result: { kind: 'unknown', code: 'native_hung' },
    cleanup: 'unconfirmed',
  });
});

test.each(cases.WAITING)(
  'MOD-84 MOD-87 a publisher that leaves $waiting waiting takes $taken pieces in all',
  async ({ texts, afterMs, taken }) => {
    const { preview, published, release } = given.makeSlowPublisher();

    await invoke(setupStream(given.spoken(texts)), stepRequest(), { preview });
    await pass(afterMs);
    await release();

    expect(published).toHaveLength(taken);
  },
);
