import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { SendRequest } from './http.types.js';
import { SingleSendClient } from './single-send.client.js';

const request: SendRequest = {
  method: 'POST',
  url: 'https://queue.fal.run/x',
  headers: { a: '1' },
  body: '{}',
  signal: undefined,
  maxBytes: 8,
};

/** The deadline signal replaced by one the case fires, so no case waits. */
function deadlineOf(context: TestContext) {
  const controller = new AbortController();
  const timeout = context.mock.method(
    AbortSignal,
    'timeout',
    () => controller.signal,
  );
  return { controller, timeout };
}

function answering(response: () => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit; receiver: unknown }[] = [];
  const fetch = function (
    this: unknown,
    input: string | URL | Request,
    init?: RequestInit,
  ) {
    assert.ok(typeof input === 'string' && init !== undefined);
    calls.push({ url: input, init, receiver: this });
    return Promise.resolve().then(response);
  };
  return { client: new SingleSendClient(fetch), calls };
}

/** A body given chunk by chunk that records whether it was cancelled. */
function streamed(chunks: number[][], headers: Record<string, string> = {}) {
  const state = { cancelled: false };
  let next = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const chunk = chunks[next++];
        if (chunk === undefined) {
          controller.close();
        } else {
          controller.enqueue(new Uint8Array(chunk));
        }
      },
      cancel() {
        state.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { state, response: () => new Response(body, { headers }) };
}

test('PIX-7 one request leaves, unbound, with its method, headers and body, following no redirect', async () => {
  const { client, calls } = answering(
    () => new Response(null, { status: 307, headers: { location: 'x' } }),
  );
  const sent = await client.sendOnce(request);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.ok(call);
  assert.equal(call.url, 'https://queue.fal.run/x');
  assert.equal(call.receiver, undefined);
  const { signal, ...init } = call.init;
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(init, {
    method: 'POST',
    headers: { a: '1' },
    body: '{}',
    redirect: 'manual',
  });
  assert.ok(sent.kind === 'response');
  assert.equal(sent.status, 307);
  assert.equal(sent.headers.get('location'), 'x');
  assert.equal(sent.bytes.byteLength, 0);
});

test('PIX-7 a request without a body sends none', async () => {
  const { client, calls } = answering(() => new Response('ok'));
  await client.sendOnce({
    method: 'GET',
    url: 'u',
    headers: {},
    signal: undefined,
    maxBytes: 8,
  });
  assert.equal('body' in (calls[0]?.init ?? {}), false);
});

test('PIX-7 a connection that fails is transport, after that one request', async () => {
  const { client, calls } = answering(() => {
    throw new TypeError('fetch failed');
  });
  assert.deepEqual(await client.sendOnce(request), {
    kind: 'failed',
    reason: 'transport',
  });
  assert.equal(calls.length, 1);
});

test('PIX-22 every request is given a deadline of 30 s, whose end is deadline', async (context) => {
  const { controller, timeout } = deadlineOf(context);
  const { client, calls } = answering(() => {
    controller.abort();
    throw new DOMException('aborted', 'TimeoutError');
  });
  assert.deepEqual(await client.sendOnce(request), {
    kind: 'failed',
    reason: 'deadline',
  });
  assert.deepEqual(
    timeout.mock.calls.map((call) => call.arguments),
    [[30_000]],
  );
  assert.equal(calls[0]?.init.signal?.aborted, true);
});

test("PIX-8 the caller's abort ends the request as aborted, also with a deadline past", async (context) => {
  const { controller: deadline } = deadlineOf(context);
  for (const alsoLate of [false, true]) {
    const caller = new AbortController();
    const { client, calls } = answering(() => {
      caller.abort();
      if (alsoLate) {
        deadline.abort();
      }
      throw new DOMException('aborted', 'AbortError');
    });
    assert.deepEqual(
      await client.sendOnce({ ...request, signal: caller.signal }),
      { kind: 'failed', reason: 'aborted' },
    );
    assert.equal(calls[0]?.init.signal?.aborted, true);
  }
});

test('PIX-22 the deadline still ends a request whose caller gave a signal', async (context) => {
  const { controller } = deadlineOf(context);
  const caller = new AbortController();
  const { client } = answering(() => {
    controller.abort();
    throw new DOMException('aborted', 'TimeoutError');
  });
  assert.deepEqual(
    await client.sendOnce({ ...request, signal: caller.signal }),
    { kind: 'failed', reason: 'deadline' },
  );
});

test('PIX-8 a body that breaks while read ends like a lost request', async () => {
  const broken = () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.error(new Error('reset'));
        },
      }),
    );
  assert.deepEqual(await answering(broken).client.sendOnce(request), {
    kind: 'failed',
    reason: 'transport',
  });
  const caller = new AbortController();
  const aborted = answering(() => {
    caller.abort();
    return broken();
  });
  assert.deepEqual(
    await aborted.client.sendOnce({ ...request, signal: caller.signal }),
    { kind: 'failed', reason: 'aborted' },
  );
});

test('PIX-21 a body of exactly the bound is read whole and in order', async () => {
  const { response, state } = streamed(
    [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8],
    ],
    {
      'content-length': '8',
    },
  );
  const sent = await answering(response).client.sendOnce(request);
  assert.deepEqual(
    sent.kind === 'response' && [...sent.bytes],
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal(state.cancelled, false);
});

test('PIX-21 a body that passes the bound is cancelled and malformed, whatever its declared length', async () => {
  const { response, state } = streamed(
    [[1, 2, 3, 4], [5, 6, 7, 8], [9], [10]],
    {
      'content-length': '2',
    },
  );
  assert.deepEqual(await answering(response).client.sendOnce(request), {
    kind: 'failed',
    reason: 'malformed',
  });
  assert.equal(state.cancelled, true);
});

test('PIX-21 a declared length over the bound is cancelled without being read', async () => {
  const { response, state } = streamed([[1]], { 'content-length': '9' });
  assert.deepEqual(await answering(response).client.sendOnce(request), {
    kind: 'failed',
    reason: 'malformed',
  });
  assert.equal(state.cancelled, true);
});
