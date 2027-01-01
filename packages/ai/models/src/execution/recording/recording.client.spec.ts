import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import type { SendContext } from '../transport/transport.types.js';
import { RecordingClient } from './recording.client.js';

const WIRE = new TextEncoder().encode('{"model":"m"}');
const URL = 'https://provider.invalid/';
const WHOLE = 'data: [DONE]\n\n';

/** A transport that asks the permit port about `WIRE` and answers with `response`. */
function makeTransport(response: Response) {
  return {
    supplier: 'openrouter' as const,
    providerSettings: () => ({ baseURL: URL, apiKey: 'sk-planted-key' }),
    buildFetch:
      (ctx: SendContext): typeof fetch =>
      () => {
        ctx.consume(WIRE);
        return Promise.resolve(response);
      },
  };
}

function makeContext(consume = vi.fn(() => true)): SendContext {
  return {
    consume,
    onEffectId: () => undefined,
    signal: new AbortController().signal,
  };
}

/** A body of the given chunks that then ends. */
function makeSource(chunks: readonly string[], cancel = vi.fn()) {
  const rest = [...chunks];
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const next = rest.shift();
        if (next === undefined) {
          controller.close();
          return;
        }
        controller.enqueue(new TextEncoder().encode(next));
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
}

async function send(response: Response, record = vi.fn()) {
  const client = new RecordingClient(makeTransport(response), record);
  const answered = await client.buildFetch(makeContext())(URL);
  return { answered, record };
}

test('MOD-200 MOD-204 a body that ends whole is passed on as it is and recorded once', async () => {
  const chunks = ['data: {"id":"g"}\n\n', 'data: [DONE]\n\n'];
  const response = new Response(makeSource(chunks), {
    status: 200,
    headers: { 'x-generation-id': 'gen-header' },
  });

  const { answered, record } = await send(response);
  const text = await answered.text();

  expect(text).toBe(chunks.join(''));
  expect([answered.status, [...answered.headers]]).toStrictEqual([
    200,
    [...response.headers],
  ]);
  expect(record.mock.calls).toMatchObject([
    [{ supplier: 'openrouter', effectId: 'gen-header', body: text }],
  ]);
});

test('MOD-204 the permit port gets the bytes that are sent, and its answer stands', async () => {
  const consume = vi.fn(() => false);
  const answers: boolean[] = [];
  const asking = {
    ...makeTransport(new Response('')),
    buildFetch:
      (ctx: SendContext): typeof fetch =>
      () => {
        answers.push(ctx.consume(WIRE));
        return Promise.resolve(new Response(''));
      },
  };

  await new RecordingClient(asking, vi.fn()).buildFetch(makeContext(consume))(
    URL,
  );

  expect(consume.mock.calls).toStrictEqual([[WIRE]]);
  expect(answers).toStrictEqual([false]);
});

test('MOD-203 a 402 is passed on untouched and not recorded', async () => {
  const response = new Response('{"error":{"message":"account"}}', {
    status: 402,
  });

  const { answered, record } = await send(response);
  await answered.text();

  expect(answered).toBe(response);
  expect(record).not.toHaveBeenCalled();
});

test('MOD-203 MOD-204 a body that breaks fails as it did, and nothing is recorded', async () => {
  const broken = new Error('connection reset');
  const source = new ReadableStream({
    pull(controller) {
      controller.error(broken);
    },
  });

  const { answered, record } = await send(new Response(source));

  await expect(answered.text()).rejects.toBe(broken);
  expect(record).not.toHaveBeenCalled();
});

test('MOD-203 MOD-204 a cancel while a chunk is awaited reaches the source once, and nothing is recorded', async () => {
  const cancel = vi.fn();
  const record = vi.fn();
  const source = new ReadableStream({
    pull: () => new Promise<void>(() => undefined),
    cancel,
  });
  const { answered } = await send(new Response(source), record);
  const reader = answered.body?.getReader();
  const reading = reader?.read();

  await reader?.cancel('stopped');
  await reading;

  expect(cancel.mock.calls).toStrictEqual([['stopped']]);
  expect(record).not.toHaveBeenCalled();
});

test('MOD-204 a record that throws leaves the body whole', async () => {
  const record = vi.fn(() => {
    throw new Error('disk full');
  });

  const { answered } = await send(new Response(makeSource([WHOLE])), record);

  await expect(answered.text()).resolves.toBe(WHOLE);
  expect(record).toHaveBeenCalledTimes(1);
});

test('MOD-204 a record that rejects leaves the body whole and no rejection unhandled', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  const record = () => Promise.reject(new Error('disk full'));
  const client = new RecordingClient(
    makeTransport(new Response(makeSource([WHOLE]))),
    record,
  );

  const answered = await client.buildFetch(makeContext())(URL);
  const text = await answered.text();
  await setImmediate();
  process.off('unhandledRejection', unhandled);

  expect(text).toBe(WHOLE);
  expect(unhandled).not.toHaveBeenCalled();
});
