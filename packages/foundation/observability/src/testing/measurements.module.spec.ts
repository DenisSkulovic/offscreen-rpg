// Specification: what a test reads of the histograms its process recorded (OBS-75).
import { metrics } from '@opentelemetry/api';
import { expect, test } from 'vitest';

import { measurements } from './measurements.module.js';

test('OBS-75 the measurements of a test are the histogram points that the process would export', async () => {
  const collect = measurements();

  metrics
    .getMeter('probe')
    .createHistogram('probe.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: [1, 2] },
    })
    .record(1.5, { kind: 'a' });

  await expect(collect()).resolves.toStrictEqual([
    {
      name: 'probe.duration',
      unit: 's',
      attributes: { kind: 'a' },
      count: 1,
      sum: 1.5,
      boundaries: [1, 2],
    },
  ]);
});

test('OBS-75 each call starts anew: what was measured before is not read', async () => {
  measurements();
  metrics.getMeter('probe').createHistogram('probe.duration').record(1);

  await expect(measurements()()).resolves.toStrictEqual([]);
});
