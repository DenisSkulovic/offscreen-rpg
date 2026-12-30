import { expect, test, vi } from 'vitest';

import { makeStripeError } from '../../test/fixtures/fake-stripe.js';
import { measurements } from '../../test/fixtures/measurements.js';
import { StripeCalls } from './stripe-call.client.js';

/** Calls on a clock that stands still, and what they record. */
function setup() {
  vi.useFakeTimers({ toFake: ['performance'] });
  const collect = measurements();
  return { calls: new StripeCalls(), collect };
}

test('BIL-196 BIL-197 BIL-198 an answered call records its seconds, by operation and outcome alone', async () => {
  const { calls, collect } = setup();

  const answer = await calls.run('read_price', async () => {
    vi.advanceTimersByTime(250);
    return await Promise.resolve('price');
  });

  expect(answer).toBe('price');
  await expect(collect()).resolves.toStrictEqual([
    {
      name: 'offscreen.billing.stripe.operation.duration',
      unit: 's',
      attributes: {
        'offscreen.billing.stripe.operation': 'read_price',
        'offscreen.billing.stripe.outcome': 'completed',
      },
      count: 1,
      sum: 0.25,
      boundaries: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 30, 60],
    },
  ]);
});

test.each([
  {
    thrown: makeStripeError({ type: 'StripeConnectionError' }),
    outcome: 'unanswered',
  },
  {
    thrown: new TypeError('a message with secret details'),
    outcome: 'unanswered',
  },
  { thrown: makeStripeError({ statusCode: 429 }), outcome: 'rate_limited' },
  { thrown: makeStripeError({ statusCode: 409 }), outcome: 'conflict' },
  { thrown: makeStripeError({ statusCode: 500 }), outcome: 'server_error' },
  { thrown: makeStripeError({ statusCode: 503 }), outcome: 'server_error' },
  {
    thrown: makeStripeError({ statusCode: 404, code: 'resource_missing' }),
    outcome: 'missing',
  },
  {
    thrown: makeStripeError({ statusCode: 400, code: 'parameter_invalid' }),
    outcome: 'refused',
  },
])(
  'BIL-197 BIL-198 a call that fails counts as $outcome and hands on the same error',
  async ({ thrown, outcome }) => {
    const { calls, collect } = setup();

    const call = calls.run('read_invoice', () => Promise.reject(thrown));

    await expect(call).rejects.toBe(thrown);
    const [measurement] = await collect();
    expect(measurement?.attributes).toStrictEqual({
      'offscreen.billing.stripe.operation': 'read_invoice',
      'offscreen.billing.stripe.outcome': outcome,
    });
  },
);
