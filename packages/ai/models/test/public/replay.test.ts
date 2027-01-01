import { setImmediate } from 'node:timers/promises';
import * as execution from '@offscreen/models/execution';
import type {
  InvokeContext,
  ModelServices,
  RecordedAnswer,
  StepRequest,
} from '@offscreen/models/execution';
import type { ModelSettings } from '@offscreen/models/schemas';
import { tool } from 'ai';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';
import { SETTINGS } from '../fixtures/settings.js';

const { AnswerReplayState, createModelServices } = execution;

const LIVE = { kind: 'live', apiKey: 'sk-planted-key' } as const;
const REHEARSED: ModelSettings = { ...SETTINGS, supplier: 'scripted' };
const NOW = 1_000_000;

function makeReply(text: string): string {
  const head = { id: 'gen-1', model: SETTINGS.modelId };
  const choice = {
    index: 0,
    delta: { content: text },
    finish_reason: 'stop',
  };
  const usage = {
    prompt_tokens: 11,
    completion_tokens: 7,
    total_tokens: 18,
    cost: 0.000123,
  };
  return [
    `data: ${JSON.stringify({ ...head, choices: [choice] })}`,
    `data: ${JSON.stringify({ ...head, choices: [], usage })}`,
    'data: [DONE]',
    '',
  ].join('\n\n');
}

function makeResponse(body: string | ReadableStream): Response {
  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream',
      'x-generation-id': 'gen-header',
      'set-cookie': 'account=acct-planted',
      'x-account': 'acct-planted',
    },
  });
}

function makeRequest(changes: Partial<StepRequest> = {}): StepRequest {
  return {
    instructions: 'Tell a short story.',
    messages: [{ role: 'user', content: 'hello' }],
    tools: {
      roll: tool({
        description: 'Rolls one die.',
        inputSchema: z.object({}),
      }),
    },
    maxOutputTokens: 5,
    abortSignal: new AbortController().signal,
    ...changes,
  };
}

/** The ports of one step on virtual time, well before its deadline. */
function makeContext(): InvokeContext {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date'],
    now: NOW,
  });
  return { deadlineAt: NOW + 100_000, consume: () => true };
}

/** Lets a stream that waits for nothing but its own turns go as far as it can. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) {
    await setImmediate();
  }
}

/** A step sent live against a stubbed `fetch`, and what was handed to `record`. */
async function recordLive(text = 'once upon a time') {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => Promise.resolve(makeResponse(makeReply(text))));
  const answers: RecordedAnswer[] = [];
  const services = createModelServices({
    settings: SETTINGS,
    transport: LIVE,
    record: (answer) => answers.push(answer),
  });
  const request = makeRequest();
  const wire = await services.steps.prepareWire(request);
  const outcome = await services.steps.invoke(request, makeContext());
  fetch
    .mockReset()
    .mockImplementation(() =>
      Promise.reject(new Error('no network in a replay')),
    );
  return { answers, outcome, wire, fetch };
}

function replayOf(
  answers: readonly RecordedAnswer[],
  settings: ModelSettings = REHEARSED,
) {
  const replay = new AnswerReplayState(answers);
  const transport = { kind: 'scripted', script: replay.script } as const;
  const services: ModelServices = createModelServices({ settings, transport });
  return { replay, services };
}

const CHANGES: {
  id: string;
  request?: Partial<StepRequest>;
  settings?: ModelSettings;
}[] = [
  {
    id: 'one word of the instructions',
    request: { instructions: 'Tell a long story.' },
  },
  {
    id: 'one word of a tool description',
    request: {
      tools: {
        roll: tool({
          description: 'Rolls two die.',
          inputSchema: z.object({}),
        }),
      },
    },
  },
  {
    id: 'one setting',
    settings: {
      ...REHEARSED,
      unitPrices: {
        inputMicrousdPerMillionTokens: '3000001',
        outputMicrousdPerMillionTokens: '15000000',
      },
    },
  },
];

test('MOD-200 MOD-201 MOD-202 MOD-203 a live step hands its whole answer once, named by the digest of its bytes, with no key and no foreign header', async () => {
  const { answers, wire } = await recordLive();

  expect(answers).toStrictEqual([
    {
      format: 1,
      requestSha256: wire.sha256,
      supplier: 'openrouter',
      effectId: 'gen-header',
      body: makeReply('once upon a time'),
    },
  ]);
  expect(JSON.stringify(answers)).not.toMatch(/planted/);
});

test('MOD-200 the answer is handed over before the step has its outcome', async () => {
  const seen: string[] = [];
  const { steps } = createModelServices({
    settings: REHEARSED,
    transport: {
      kind: 'scripted',
      script: () => makeResponse(makeReply('hello')),
    },
    record: () => void seen.push('recorded'),
  });

  await steps.invoke(makeRequest(), makeContext());
  seen.push('outcome');

  expect(seen).toStrictEqual(['recorded', 'outcome']);
});

test('MOD-204 a record that throws leaves the outcome as it is without recording', async () => {
  const transport = {
    kind: 'scripted',
    script: () => makeResponse(makeReply('hello')),
  } as const;
  const plain = createModelServices({ settings: REHEARSED, transport });
  const record = vi.fn(() => {
    throw new Error('disk full');
  });
  const recording = createModelServices({
    settings: REHEARSED,
    transport,
    record,
  });

  const expected = await plain.steps.invoke(makeRequest(), makeContext());
  const outcome = await recording.steps.invoke(makeRequest(), makeContext());

  expect(record).toHaveBeenCalledTimes(1);
  expect(outcome).toStrictEqual(expected);
});

test('MOD-203 MOD-204 a cancelled step cancels its source once and records nothing', async () => {
  const cancel = vi.fn();
  const record = vi.fn();
  const first = new TextEncoder().encode(
    `data: ${JSON.stringify({ id: 'gen-1', model: 'm', choices: [{ index: 0, delta: { content: 'par' } }] })}\n\n`,
  );
  const source = new ReadableStream({
    start(controller) {
      controller.enqueue(first);
    },
    pull: () => new Promise(() => undefined),
    cancel,
  });
  const { steps } = createModelServices({
    settings: REHEARSED,
    transport: { kind: 'scripted', script: () => makeResponse(source) },
    record,
  });
  const caller = new AbortController();

  const invoking = steps.invoke(
    makeRequest({ abortSignal: caller.signal }),
    makeContext(),
  );
  await settle();
  caller.abort();
  const outcome = await invoking;

  expect(outcome.result.kind).toBe('unknown');
  expect(outcome.cleanup).toBe('confirmed');
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(record).not.toHaveBeenCalled();
});

test('MOD-205 MOD-208 a replay of a live answer gives the same result, tokens, cost and effect id, without a network', async () => {
  const recorded = await recordLive();
  const { replay, services } = replayOf(recorded.answers);

  const outcome = await services.steps.invoke(makeRequest(), makeContext());

  expect(outcome).toStrictEqual(recorded.outcome);
  expect(outcome.evidence).toMatchObject({
    effectIds: ['gen-header', 'gen-1'],
    usage: { input: 11, output: 7 },
    cost: '0.000123',
  });
  expect({ misses: replay.misses, unused: replay.unused }).toStrictEqual({
    misses: [],
    unused: 0,
  });
  expect(recorded.fetch).not.toHaveBeenCalled();
});

test.each(CHANGES)(
  'MOD-207 MOD-208 a replay misses a request with $id changed',
  async ({ request, settings }) => {
    const recorded = await recordLive();
    const { replay, services } = replayOf(recorded.answers, settings);
    const changed = makeRequest(request);
    const { sha256 } = await services.steps.prepareWire(changed);

    const outcome = await services.steps.invoke(changed, makeContext());

    expect(outcome.result.kind).toBe('unknown');
    expect(replay.misses).toStrictEqual([sha256]);
    expect(replay.unused).toBe(1);
    expect(recorded.fetch).not.toHaveBeenCalled();
    expect(sha256).not.toBe(recorded.wire.sha256);
  },
);

test('MOD-203 an answer over the response bound is not recorded', async () => {
  const record = vi.fn();
  const over = `: ${'x'.repeat(8_388_608)}\n\n${makeReply('hello')}`;
  const { steps } = createModelServices({
    settings: REHEARSED,
    transport: { kind: 'scripted', script: () => makeResponse(over) },
    record,
  });

  const outcome = await steps.invoke(makeRequest(), makeContext());

  expect(outcome.result.kind).toBe('unknown');
  expect(record).not.toHaveBeenCalled();
});
