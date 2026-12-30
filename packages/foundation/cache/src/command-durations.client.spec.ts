// Specification: what is recorded of each command to Redis (CA-61 to CA-63).
import { tracingChannel } from 'node:diagnostics_channel';

import { CHANNELS, ErrorReply, TimeoutError, TimeoutReadError } from 'redis';
import { expect, onTestFinished, test, vi } from 'vitest';

import { measurements } from '../test/fixtures/measurements.js';
import { CommandDurations } from './command-durations.client.js';
import { createRedisClient } from './command.module.js';

const URL = 'redis://cache:pw@redis.test:6379';

/** A watch on a clock that stands still, ended with the case. */
function setup() {
  vi.useFakeTimers({ toFake: ['performance'] });
  const collect = measurements();
  onTestFinished(new CommandDurations().watch());
  return { collect };
}

/** A command or a transaction as the SDK announces it, ending after a quarter of a second. */
async function announce(
  channel: string,
  context: object,
  reply: () => Promise<unknown> = () => Promise.resolve('OK'),
): Promise<void> {
  const announced = tracingChannel<unknown, object>(channel).tracePromise(
    async () => {
      vi.advanceTimersByTime(250);
      return await reply();
    },
    { ...context },
  );
  await announced.catch(() => undefined);
}

function point(command: string, outcome: string) {
  return {
    name: 'offscreen.redis.command.duration',
    attributes: {
      'offscreen.redis.command': command,
      'offscreen.redis.outcome': outcome,
    },
  };
}

test('CA-61 CA-62 a command records its seconds, by its name and outcome alone', async () => {
  const { collect } = setup();

  await announce(CHANNELS.TRACE_COMMAND, {
    command: 'SET',
    args: ['SET', 'rate:someone', '?'],
    serverAddress: 'redis.test',
  });

  await expect(collect()).resolves.toStrictEqual([
    {
      ...point('set', 'completed'),
      unit: 's',
      count: 1,
      sum: 0.25,
      boundaries: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
    },
  ]);
});

test.each<{ error: Error; outcome: string }>([
  { error: new TimeoutError('waiting'), outcome: 'timeout' },
  { error: new TimeoutReadError(100), outcome: 'timeout' },
  { error: new ErrorReply('NOPERM of rate:someone'), outcome: 'refused' },
  { error: new Error('redis://cache:pw@redis.test'), outcome: 'unavailable' },
])(
  'CA-63 a command that failed with $error.constructor.name counts as $outcome',
  async ({ error, outcome }) => {
    const { collect } = setup();

    await announce(CHANNELS.TRACE_COMMAND, { command: 'GET' }, () =>
      Promise.reject(error),
    );

    const [measured] = await collect();
    expect(measured?.attributes).toStrictEqual(
      point('get', outcome).attributes,
    );
  },
);

test('CA-61 CA-62 a transaction records once, as multi, and a pipeline only by its commands', async () => {
  const { collect } = setup();

  await announce(CHANNELS.TRACE_BATCH, { batchMode: 'MULTI', batchSize: 3 });
  await announce(CHANNELS.TRACE_BATCH, { batchMode: 'PIPELINE', batchSize: 2 });

  const measured = await collect();
  expect(
    measured.map(({ attributes, count }) => [attributes, count]),
  ).toStrictEqual([[point('multi', 'completed').attributes, 1]]);
});

test('CA-61 a command of a client that createRedisClient made is recorded once, however many clients there are', async () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  const collect = measurements();
  const watch = vi.spyOn(CommandDurations.prototype, 'watch');
  const first = createRedisClient(URL, () => undefined);
  createRedisClient(URL, () => undefined);

  await first.publish('a-channel', '1').catch(() => undefined);

  expect(watch.mock.calls).toHaveLength(1);
  const measured = await collect();
  expect(
    measured.map(({ attributes, count }) => [attributes, count]),
  ).toStrictEqual([[point('publish', 'unavailable').attributes, 1]]);
});
