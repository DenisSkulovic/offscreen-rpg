// The host API's readiness probe, with the request and the clock replaced.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { RequestOptions } from 'node:https';
import { test } from 'vitest';
import { waitForApi } from './host-readiness.ts';
import type { SendProbe } from './host-readiness.ts';

/** What the API does with one probe: answers, fails, or neither. */
type Behaviour =
  { readonly status: number } | { readonly code: string } | 'silent';

/** Sends no request: each probe takes the next behaviour, and the last one repeats. */
function scripted(...behaviours: readonly [Behaviour, ...Behaviour[]]) {
  const sent: RequestOptions[] = [];
  const request: SendProbe = (options, onResponse) => {
    const behaviour =
      behaviours[Math.min(sent.length, behaviours.length - 1)] ?? 'silent';
    sent.push(options);
    const probe = Object.assign(new EventEmitter(), {
      destroy: () => undefined,
      end: () => {
        if (behaviour === 'silent') {
          return;
        }
        queueMicrotask(() => {
          if ('code' in behaviour) {
            const error = Object.assign(new Error('x'), behaviour);
            probe.emit('error', error);
            return;
          }
          const response = Object.assign(new EventEmitter(), {
            statusCode: behaviour.status,
            destroy: () => undefined,
            resume: () => {
              queueMicrotask(() => response.emit('end'));
            },
          });
          onResponse(response);
        });
      },
    });
    return probe;
  };
  return { request, sent };
}

const API = { certPem: 'PEM', port: 3101, sleep: () => Promise.resolve() };

test('probe retries only refusal and authenticated 503, succeeds only on 200', async () => {
  const { request, sent } = scripted(
    { code: 'ECONNREFUSED' },
    { status: 503 },
    { status: 200 },
  );
  await waitForApi({ ...API, request });
  assert.equal(sent.length, 3);
});

test('DEV-13 probe trusts the checkout’s certificate alone and sends no headers', async () => {
  const { request, sent } = scripted({ status: 200 });
  await waitForApi({ ...API, request });
  assert.deepEqual(sent, [
    {
      method: 'GET',
      host: '127.0.0.1',
      port: 3101,
      path: '/healthz/ready',
      ca: 'PEM',
      rejectUnauthorized: true,
      agent: false,
    },
  ]);
});

test.each([
  [{ status: 404 }, 'host API readiness returned an unexpected status'],
  [{ status: 301 }, 'host API readiness returned an unexpected status'],
  [{ status: 401 }, 'host API readiness returned an unexpected status'],
  [{ status: 500 }, 'host API readiness returned an unexpected status'],
  [{ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, 'host API readiness failed'],
  [{ code: 'ECONNRESET' }, 'host API readiness failed'],
])(
  'probe refuses any other status or error without retry, and sanitizes: %j',
  async (behaviour, message) => {
    const { request, sent } = scripted(behaviour, { status: 200 });
    await assert.rejects(waitForApi({ ...API, request }), { message });
    assert.equal(sent.length, 1);
  },
);

test('probe gives up on an API that does not answer within the attempt’s limit', async () => {
  const { request, sent } = scripted('silent');
  await assert.rejects(waitForApi({ ...API, request, attemptMs: 5 }), {
    message: 'host API readiness failed',
  });
  assert.equal(sent.length, 1);
});

test('probe stops at the total deadline of the monotonic clock', async () => {
  const { request, sent } = scripted({ status: 503 });
  let clock = 0;
  await assert.rejects(
    waitForApi({
      ...API,
      request,
      now: () => clock,
      sleep: (ms) => {
        clock += ms;
        return Promise.resolve();
      },
      deadlineMs: 1000,
      retryMs: 300,
    }),
    { message: 'host API readiness deadline exceeded' },
  );
  // At 0, 300, 600 and 900 ms; a further wait would pass the deadline.
  assert.equal(sent.length, 4);
});
