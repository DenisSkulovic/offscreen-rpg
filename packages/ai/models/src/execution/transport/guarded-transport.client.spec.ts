// The guarded `fetch` of one exchange, over a provider endpoint that only records.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { GuardedTransportClient } from './guarded-transport.client.js';
import { TransportRefused, WireCaptured } from './transport.errors.js';
import type { ProviderEndpoint, SendContext } from './transport.types.js';

const BASE = 'https://provider.invalid/api/v1';
const URL_OK = `${BASE}/chat/completions`;
const tick = () => new Promise((resolve) => setImmediate(resolve));
const post = (body = '{"a":1}') => ({ method: 'POST', body });

function transport(
  answer: (signal: AbortSignal) => Response = () => new Response('ok'),
) {
  const sends: { wire: string; request: Request; signal: AbortSignal }[] = [];
  const reads: unknown[] = [];
  const record = Promise.resolve(new Response('{}'));
  const provider: ProviderEndpoint = {
    supplier: 'scripted',
    apiKey: 'dummy-key',
    postWire: (wire, request, signal) => {
      sends.push({ wire: Buffer.from(wire).toString(), request, signal });
      return Promise.resolve(answer(signal));
    },
    readGeneration: (...args) => {
      reads.push(args);
      return record;
    },
  };
  const client = new GuardedTransportClient(
    {
      baseURL: BASE,
      endpointPath: '/chat/completions',
      maxRequestBytes: 64,
      maxResponseBytes: 16,
      effectIdHeaders: ['x-generation-id', 'x-request-id'],
    },
    provider,
  );
  return { client, sends, reads, record };
}

const ctx = (over: Partial<SendContext> = {}): SendContext => ({
  consume: () => true,
  onEffectId: () => undefined,
  signal: new AbortController().signal,
  ...over,
});
const refused = (reason: string) => (error: unknown) =>
  error instanceof TransportRefused && error.reason === reason;
const cancellable = (init: ResponseInit) => {
  const state = { cancelled: false };
  const body = new ReadableStream({
    cancel() {
      state.cancelled = true;
    },
  });
  return { state, response: new Response(body, init) };
};

test('MOD-38: the supplier, provider settings and record read are the endpoint’s', () => {
  const { client, reads, record } = transport();
  assert.equal(client.supplier, 'scripted');
  assert.deepEqual(client.providerSettings(), {
    baseURL: BASE,
    apiKey: 'dummy-key',
  });
  const signal = new AbortController().signal;
  assert.equal(client.readGeneration('gen-1', signal), record);
  assert.deepEqual(reads, [['gen-1', signal]]);
});

test('MOD-3 MOD-44: the provider receives exactly the bytes the permit port saw, after it', async () => {
  const { client, sends } = transport();
  const consumed: [string, number][] = [];
  const response = await client.fetchFor(
    ctx({
      consume: (bytes) => {
        consumed.push([Buffer.from(bytes).toString(), sends.length]);
        return true;
      },
    }),
  )(URL_OK, post());
  assert.equal(await response.text(), 'ok');
  assert.deepEqual(consumed, [['{"a":1}', 0]]);
  assert.deepEqual(
    sends.map((one) => one.wire),
    ['{"a":1}'],
  );
});

test('MOD-3 MOD-43: a refused permit sends nothing', async () => {
  const { client, sends } = transport();
  await assert.rejects(
    client.fetchFor(ctx({ consume: () => false }))(URL_OK, post()),
    refused('permit'),
  );
  assert.equal(sends.length, 0);
});

test('MOD-2: URL, method and oversize request are refused before the permit and the send', async () => {
  const { client, sends } = transport();
  let consumed = 0;
  const fetch = client.fetchFor(
    ctx({ consume: () => ((consumed += 1), true) }),
  );
  await assert.rejects(fetch(`${BASE}/other`, post()), refused('url'));
  await assert.rejects(fetch(`${URL_OK}?x=1`, post()), refused('url'));
  await assert.rejects(
    fetch(URL_OK, { method: 'PUT', body: '{}' }),
    refused('method'),
  );
  await assert.rejects(
    fetch(URL_OK, post('x'.repeat(65))),
    refused('request-size'),
  );
  assert.deepEqual([sends.length, consumed], [0, 0]);
  await fetch(URL_OK, post('x'.repeat(64)));
  assert.deepEqual([sends.length, consumed], [1, 1]);
});

test('MOD-7: a capture stores the exact bytes, throws WireCaptured and makes no send or permit call', async () => {
  const { client, sends } = transport();
  let consumed = 0;
  const capture: { bytes?: Uint8Array } = {};
  await assert.rejects(
    client.fetchFor(ctx({ capture, consume: () => ((consumed += 1), true) }))(
      URL_OK,
      post(),
    ),
    WireCaptured,
  );
  assert.equal(Buffer.from(capture.bytes ?? []).toString(), '{"a":1}');
  assert.deepEqual([sends.length, consumed], [0, 0]);
});

test('MOD-4: each redirect status is refused, its body cancelled, and never followed', async () => {
  for (const status of [300, 302, 399]) {
    const { state, response } = cancellable({
      status,
      headers: {
        location: 'https://elsewhere.invalid/',
        'x-generation-id': 'g',
      },
    });
    const { client, sends } = transport(() => response);
    const ids: string[] = [];
    await assert.rejects(
      client.fetchFor(ctx({ onEffectId: (id) => void ids.push(id) }))(
        URL_OK,
        post(),
      ),
      { name: 'TypeError', message: /redirect/u },
    );
    await tick();
    assert.equal(state.cancelled, true, String(status));
    assert.equal(sends.length, 1);
    assert.deepEqual(ids, []);
  }
});

test('MOD-5: a response of exactly the bound is read and a byte more errors the body, counting raw bytes', async () => {
  const counted: number[] = [];
  const guard = { recordRawBytes: (bytes: number) => void counted.push(bytes) };
  const at = transport(() => new Response('x'.repeat(16)));
  const whole = await at.client.fetchFor(ctx({ guard }))(URL_OK, post());
  assert.equal(await whole.text(), 'x'.repeat(16));
  const over = transport(() => new Response('x'.repeat(17)));
  const response = await over.client.fetchFor(ctx({ guard }))(URL_OK, post());
  await assert.rejects(response.text(), refused('response-size'));
  assert.deepEqual(counted, [16, 17]);
});

test('MOD-5: the bounded response keeps its status and headers, and an empty one stays empty', async () => {
  const { client } = transport(
    () =>
      new Response('no', {
        status: 429,
        statusText: 'Slow down',
        headers: { 'retry-after': '1' },
      }),
  );
  const response = await client.fetchFor(ctx())(URL_OK, post());
  assert.equal(response.status, 429);
  assert.equal(response.statusText, 'Slow down');
  assert.equal(response.headers.get('retry-after'), '1');
  const empty = transport(() => new Response(null, { status: 204 }));
  assert.equal((await empty.client.fetchFor(ctx())(URL_OK, post())).body, null);
});

test('MOD-20 MOD-62: the header effect id is delivered once and never delays the body', async () => {
  const ids: string[] = [];
  const { client } = transport(
    () =>
      new Response('ok', {
        headers: { 'x-generation-id': '  ', 'x-request-id': 'gen-1' },
      }),
  );
  const response = await client.fetchFor(
    ctx({
      onEffectId: (id) => {
        ids.push(id);
        return new Promise(() => undefined);
      },
    }),
  )(URL_OK, post());
  assert.equal(await response.text(), 'ok');
  assert.deepEqual(ids, ['gen-1']);
});

test('MOD-20: no header means no call to the port', async () => {
  let calls = 0;
  const { client } = transport();
  await client.fetchFor(
    ctx({
      onEffectId: () => {
        calls += 1;
      },
    }),
  )(URL_OK, post());
  await tick();
  assert.equal(calls, 0);
});

test('MOD-16: the caller’s and the request’s abort both reach the provider', async () => {
  for (const which of ['caller', 'request'] as const) {
    const controllers = {
      caller: new AbortController(),
      request: new AbortController(),
    };
    const { client, sends } = transport();
    await client.fetchFor(ctx({ signal: controllers.caller.signal }))(URL_OK, {
      ...post(),
      signal: controllers.request.signal,
    });
    assert.equal(sends[0]?.signal.aborted, false);
    controllers[which].abort();
    assert.equal(sends[0].signal.aborted, true, which);
  }
});

test('MOD-16 MOD-20: a response that arrives after the abort is refused unread with the abort’s reason, its id reported', async () => {
  const controller = new AbortController();
  const reason = new Error('stopped by the caller');
  const { state, response } = cancellable({
    headers: { 'x-generation-id': 'gen-late' },
  });
  const { client } = transport(() => {
    controller.abort(reason);
    return response;
  });
  const ids: string[] = [];
  await assert.rejects(
    client.fetchFor(
      ctx({
        signal: controller.signal,
        onEffectId: (id) => void ids.push(id),
      }),
    )(URL_OK, post()),
    (error) => error === reason,
  );
  await tick();
  assert.equal(state.cancelled, true);
  assert.deepEqual(ids, ['gen-late']);
});
