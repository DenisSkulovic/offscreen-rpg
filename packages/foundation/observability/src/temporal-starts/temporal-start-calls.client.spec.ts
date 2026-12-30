import { expect, test, vi } from 'vitest';

import { recording } from '../../test/pool-metrics-support.js';
import { TemporalStartCalls } from './temporal-start-calls.client.js';

/** The interceptor on a clock that stands still, a start of one Workflow, and what is recorded. */
function setup() {
  vi.useFakeTimers({ toFake: ['performance'] });
  const collect = recording();
  const start = { workflowType: 'storyWorkflow', options: { id: 'story/1' } };
  const measurements = async () => {
    const { exported } = await collect();
    return exported.flatMap(({ descriptor, dataPoints }) =>
      dataPoints.map(({ attributes, value }) => ({
        name: descriptor.name,
        unit: descriptor.unit,
        attributes,
        value,
      })),
    );
  };
  return {
    temporalStartCalls: new TemporalStartCalls(),
    start,
    measurements,
  };
}

test('OBS-68 OBS-69 OBS-71 an answered start records its seconds by workflow type and outcome alone', async () => {
  const { temporalStartCalls, start, measurements } = setup();
  const seen: unknown[] = [];

  const answer = await temporalStartCalls.startWithDetails(
    start,
    async (given) => {
      seen.push(given);
      vi.advanceTimersByTime(250);
      return await Promise.resolve('run-1');
    },
  );

  expect(answer).toBe('run-1');
  expect(seen).toStrictEqual([start]);
  await expect(measurements()).resolves.toMatchObject([
    {
      name: 'offscreen.temporal.workflow.start.duration',
      unit: 's',
      attributes: {
        'offscreen.temporal.workflow_type': 'storyWorkflow',
        'offscreen.temporal.outcome': 'completed',
      },
      value: {
        count: 1,
        sum: 0.25,
        buckets: {
          boundaries: [
            0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30,
          ],
        },
      },
    },
  ]);
});

test('OBS-69 OBS-70 OBS-71 a start that fails counts by how it failed and hands on the same error', async () => {
  const { temporalStartCalls, start, measurements } = setup();
  const thrown = Object.assign(new Error('a message naming story/1'), {
    name: 'ServiceError',
    cause: { code: 4 },
  });

  const call = temporalStartCalls.startWithDetails(start, () =>
    Promise.reject(thrown),
  );

  await expect(call).rejects.toBe(thrown);
  const [measurement] = await measurements();
  expect(measurement?.attributes).toStrictEqual({
    'offscreen.temporal.workflow_type': 'storyWorkflow',
    'offscreen.temporal.outcome': 'timeout',
  });
});
