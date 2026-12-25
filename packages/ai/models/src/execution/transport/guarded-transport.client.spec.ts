import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { GuardedTransportClient } from './guarded-transport.client.js';
import {
  TransportRefusedError,
  WireCapturedError,
} from './transport.errors.js';
import type { ProviderEndpoint, SendContext } from './transport.types.js';

const BASE = 'https://provider.invalid/api/v1';
const ENDPOINT = `${BASE}/chat/completions`;
const BODY = '{"a":1}';
const POST = { method: 'POST', body: BODY };

/** The client over a provider endpoint that only records; `order` is what happened, in turn. */
function setup(answer: () => Response = () => new Response('ok')) {
  const order: string[] = [];
  const signals: AbortSignal[] = [];
  const record = new Response('{}');
  const findGeneration = vi.fn(() => Promise.resolve(record));
  const provider: ProviderEndpoint = {
    supplier: 'scripted',
    apiKey: 'dummy-key',
    postWire: (wire, _request, signal) => {
      order.push(`sent ${Buffer.from(wire).toString()}`);
      signals.push(signal);
      return Promise.resolve(answer());
    },
    findGeneration,
  };
  const guardedTransportClient = new GuardedTransportClient(
    {
      baseURL: BASE,
      endpointPath: '/chat/completions',
      maxRequestBytes: 64,
      maxResponseBytes: 16,
      effectIdHeaders: ['x-generation-id', 'x-request-id'],
    },
    provider,
  );
  const makeContext = (changes: Partial<SendContext> = {}): SendContext => ({
    consume: (bytes) => {
      order.push(`permitted ${Buffer.from(bytes).toString()}`);
      return true;
    },
    onEffectId: (id) => {
      order.push(`effect id ${id}`);
    },
    signal: new AbortController().signal,
    ...changes,
  });
  return {
    guardedTransportClient,
    makeContext,
    order,
    signals,
    record,
    findGeneration,
  };
}

/** A response whose unread body tells when it is cancelled. */
function makeCancellable(init: ResponseInit) {
  const cancel = vi.fn();
  return {
    cancel,
    response: new Response(new ReadableStream({ cancel }), init),
  };
}

test("MOD-38 the supplier is the endpoint's", () => {
  const { guardedTransportClient } = setup();

  expect(guardedTransportClient.supplier).toBe('scripted');
});

test('MOD-2 MOD-6 the SDK is given the configured base URL and the credential of the endpoint', () => {
  const { guardedTransportClient } = setup();

  const settings = guardedTransportClient.providerSettings();

  expect(settings).toStrictEqual({ baseURL: BASE, apiKey: 'dummy-key' });
});

test('MOD-22 a record is read from the endpoint with the id and the signal', async () => {
  const { guardedTransportClient, findGeneration, record } = setup();
  const { signal } = new AbortController();

  const answer = await guardedTransportClient.findGeneration('gen-1', signal);

  expect(answer).toBe(record);
  expect(findGeneration.mock.calls).toStrictEqual([['gen-1', signal]]);
});

test('MOD-3 MOD-44 the provider receives the bytes the permit port saw, after it', async () => {
  const { guardedTransportClient, makeContext, order } = setup();
  const send = guardedTransportClient.buildFetch(makeContext());

  const response = await send(ENDPOINT, POST);

  await expect(response.text()).resolves.toBe('ok');
  expect(order).toStrictEqual([`permitted ${BODY}`, `sent ${BODY}`]);
});

test.each([
  { permit: false },
  { permit: Promise.resolve(true) },
  { permit: 1 },
  { permit: 'true' },
  { permit: {} },
  { permit: undefined },
])(
  'MOD-3 MOD-43 a permit port that answers $permit sends nothing',
  async ({ permit }) => {
    const { guardedTransportClient, makeContext, order } = setup();
    const context = Object.assign(makeContext(), { consume: () => permit });
    const send = guardedTransportClient.buildFetch(context);

    const sending = send(ENDPOINT, POST);

    await expect(sending).rejects.toThrow(new TransportRefusedError('permit'));
    expect(order).toStrictEqual([]);
  },
);

test.each([{ url: `${BASE}/other` }, { url: `${ENDPOINT}?x=1` }])(
  'MOD-2 MOD-150 a request to $url is refused before the permit and the send',
  async ({ url }) => {
    const { guardedTransportClient, makeContext, order } = setup();
    const send = guardedTransportClient.buildFetch(makeContext());

    const sending = send(url, POST);

    await expect(sending).rejects.toThrow(new TransportRefusedError('url'));
    expect(order).toStrictEqual([]);
  },
);

test('MOD-148 MOD-150 a PUT is refused before the permit and the send', async () => {
  const { guardedTransportClient, makeContext, order } = setup();
  const send = guardedTransportClient.buildFetch(makeContext());

  const sending = send(ENDPOINT, { method: 'PUT', body: '{}' });

  await expect(sending).rejects.toThrow(new TransportRefusedError('method'));
  expect(order).toStrictEqual([]);
});

test('MOD-149 MOD-150 a request a byte over the bound is refused before the permit and the send', async () => {
  const { guardedTransportClient, makeContext, order } = setup();
  const send = guardedTransportClient.buildFetch(makeContext());

  const sending = send(ENDPOINT, { method: 'POST', body: 'x'.repeat(65) });

  await expect(sending).rejects.toThrow(
    new TransportRefusedError('request_size'),
  );
  expect(order).toStrictEqual([]);
});

test('MOD-149 a request of exactly the bound is sent', async () => {
  const { guardedTransportClient, makeContext, order } = setup();
  const send = guardedTransportClient.buildFetch(makeContext());
  const body = 'x'.repeat(64);

  await send(ENDPOINT, { method: 'POST', body });

  expect(order).toStrictEqual([`permitted ${body}`, `sent ${body}`]);
});

test('MOD-7 MOD-47 MOD-90 a capture takes the bytes, and neither asks a permit nor sends', async () => {
  const { guardedTransportClient, makeContext, order } = setup();
  const captured: string[] = [];
  const context = makeContext({
    onCapture: (bytes) => {
      captured.push(Buffer.from(bytes).toString());
    },
  });

  const sending = guardedTransportClient.buildFetch(context)(ENDPOINT, POST);

  await expect(sending).rejects.toThrow(new WireCapturedError());
  expect(captured).toStrictEqual([BODY]);
  expect(order).toStrictEqual([]);
});

test.each([{ status: 300 }, { status: 302 }, { status: 399 }])(
  'MOD-4 MOD-151 the redirect $status fails the call, unread, unreported and not followed',
  async ({ status }) => {
    const { response, cancel } = makeCancellable({
      status,
      headers: {
        location: 'https://elsewhere.invalid/',
        'x-generation-id': 'gen-1',
      },
    });
    const { guardedTransportClient, makeContext, order } = setup(
      () => response,
    );
    const send = guardedTransportClient.buildFetch(makeContext());

    const sending = send(ENDPOINT, POST);

    await expect(sending).rejects.toThrow(new TypeError('redirect refused'));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(order).toStrictEqual([`permitted ${BODY}`, `sent ${BODY}`]);
  },
);

test('MOD-5 a response of exactly the bound is read, its raw bytes counted', async () => {
  const { guardedTransportClient, makeContext } = setup(
    () => new Response('x'.repeat(16)),
  );
  const recordRawBytes = vi.fn();
  const context = makeContext({ guard: { recordRawBytes } });

  const response = await guardedTransportClient.buildFetch(context)(
    ENDPOINT,
    POST,
  );

  await expect(response.text()).resolves.toBe('xxxxxxxxxxxxxxxx');
  expect(recordRawBytes.mock.calls).toStrictEqual([[16]]);
});

test('MOD-5 a response a byte over the bound fails its stream, its raw bytes counted', async () => {
  const { guardedTransportClient, makeContext } = setup(
    () => new Response('x'.repeat(17)),
  );
  const recordRawBytes = vi.fn();
  const context = makeContext({ guard: { recordRawBytes } });

  const response = await guardedTransportClient.buildFetch(context)(
    ENDPOINT,
    POST,
  );

  await expect(response.text()).rejects.toThrow(
    new TransportRefusedError('response_size'),
  );
  expect(recordRawBytes.mock.calls).toStrictEqual([[17]]);
});

test('MOD-5 the response bound holds for all chunks together', async () => {
  const chunks = ['x'.repeat(10), 'x'.repeat(7)];
  const { guardedTransportClient, makeContext } = setup(
    () =>
      new Response(
        ReadableStream.from(chunks).pipeThrough(new TextEncoderStream()),
      ),
  );
  const send = guardedTransportClient.buildFetch(makeContext());

  const response = await send(ENDPOINT, POST);

  await expect(response.text()).rejects.toThrow(
    new TransportRefusedError('response_size'),
  );
});

test('MOD-121 a refused response keeps its status, status text and headers', async () => {
  const { guardedTransportClient, makeContext } = setup(
    () =>
      new Response('no', {
        status: 429,
        statusText: 'Slow down',
        headers: { 'retry-after': '1' },
      }),
  );
  const send = guardedTransportClient.buildFetch(makeContext());

  const response = await send(ENDPOINT, POST);

  expect(response.status).toBe(429);
  expect(response.statusText).toBe('Slow down');
  expect(response.headers.get('retry-after')).toBe('1');
});

test('MOD-5 a response without a body keeps none', async () => {
  const { guardedTransportClient, makeContext } = setup(
    () => new Response(null, { status: 204 }),
  );
  const send = guardedTransportClient.buildFetch(makeContext());

  const response = await send(ENDPOINT, POST);

  expect(response.status).toBe(204);
  expect(response.body).toBeNull();
});

test.each([
  { port: 'never answers', answer: () => new Promise<void>(() => undefined) },
  { port: 'fails', answer: () => Promise.reject(new Error('port down')) },
])(
  'MOD-20 MOD-60 MOD-62 the effect id of the first header that has one is reported once, though the port $port',
  async ({ answer }) => {
    const headers = { 'x-generation-id': '  ', 'x-request-id': 'gen-1' };
    const { guardedTransportClient, makeContext } = setup(
      () => new Response('ok', { headers }),
    );
    const onEffectId = vi.fn(answer);
    const context = makeContext({ onEffectId });

    const response = await guardedTransportClient.buildFetch(context)(
      ENDPOINT,
      POST,
    );

    await expect(response.text()).resolves.toBe('ok');
    expect(onEffectId.mock.calls).toStrictEqual([['gen-1']]);
  },
);

test('MOD-119 the effect id is reported before the body is read', async () => {
  const { guardedTransportClient, makeContext, order } = setup(
    () => new Response('ok', { headers: { 'x-generation-id': 'gen-1' } }),
  );
  const send = guardedTransportClient.buildFetch(makeContext());

  const response = await send(ENDPOINT, POST);

  expect(response.bodyUsed).toBe(false);
  expect(order.at(-1)).toBe('effect id gen-1');
});

test('MOD-60 a response without a configured header reports no effect id', async () => {
  const { guardedTransportClient, makeContext, order } = setup(
    () => new Response('ok', { headers: { 'x-other': 'gen-1' } }),
  );
  const send = guardedTransportClient.buildFetch(makeContext());

  await send(ENDPOINT, POST);
  await setImmediate();

  expect(order).toStrictEqual([`permitted ${BODY}`, `sent ${BODY}`]);
});

test.each([{ aborted: 'caller' }, { aborted: 'request' }] as const)(
  'MOD-16 the abort of the $aborted reaches the provider',
  async ({ aborted }) => {
    const controllers = {
      caller: new AbortController(),
      request: new AbortController(),
    };
    const { guardedTransportClient, makeContext, signals } = setup();
    const send = guardedTransportClient.buildFetch(
      makeContext({ signal: controllers.caller.signal }),
    );
    await send(ENDPOINT, { ...POST, signal: controllers.request.signal });
    const before = signals.map((signal) => signal.aborted);

    controllers[aborted].abort();

    expect(before).toStrictEqual([false]);
    expect(signals.map((signal) => signal.aborted)).toStrictEqual([true]);
  },
);

test("MOD-16 MOD-119 a response after the abort is refused unread with the abort's reason, its effect id reported", async () => {
  const controller = new AbortController();
  const reason = new Error('stopped by the caller');
  const { response, cancel } = makeCancellable({
    headers: { 'x-generation-id': 'gen-late' },
  });
  const { guardedTransportClient, makeContext, order } = setup(() => {
    controller.abort(reason);
    return response;
  });
  const context = makeContext({ signal: controller.signal });

  const sending = guardedTransportClient.buildFetch(context)(ENDPOINT, POST);

  await expect(sending).rejects.toBe(reason);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(order.at(-1)).toBe('effect id gen-late');
});
