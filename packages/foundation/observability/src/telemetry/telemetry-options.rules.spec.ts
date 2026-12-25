import { expect, test } from 'vitest';

import { decideTelemetry } from './telemetry-options.rules.js';

const ENDPOINT = 'http://collector.test:4317';

test.each([
  { enabled: undefined },
  { enabled: false },
  { enabled: 'true' },
  { enabled: 'false' },
  { enabled: 1 },
])(
  'OBS-6 telemetry is off with enabled "$enabled", whatever else is configured',
  ({ enabled }) => {
    const options = Object.assign<object, object>(
      { endpoint: 'ftp://h:1', sampleRatio: 2 },
      { enabled },
    );

    const decision = decideTelemetry(options);

    expect(decision).toBeUndefined();
  },
);

test.each([
  {
    endpoint: 'http://collector.test:4317/v1?token=x',
    origin: 'http://collector.test:4317',
  },
  {
    endpoint: 'https://user:pass@collector.test/path',
    origin: 'https://collector.test',
  },
])(
  'OBS-7 OBS-12 the endpoint $endpoint is read as the origin $origin, and every trace is sampled',
  ({ endpoint, origin }) => {
    const decision = decideTelemetry({ enabled: true, endpoint });

    expect(decision).toStrictEqual({ origin, ratio: 1 });
  },
);

test.each([
  {
    endpoint: undefined,
    message: 'Telemetry is enabled without an endpoint.',
  },
  { endpoint: '', message: 'Telemetry is enabled without an endpoint.' },
  {
    endpoint: 'http://user:hunter2@bad host',
    message: 'Telemetry endpoint is not a valid URL.',
  },
  {
    endpoint: 'ftp://hunter2:1',
    message: 'Telemetry endpoint must be http or https.',
  },
  {
    endpoint: 'grpc://hunter2:4317',
    message: 'Telemetry endpoint must be http or https.',
  },
])(
  'OBS-7 the endpoint "$endpoint" is refused without its value',
  ({ endpoint, message }) => {
    const options = { enabled: true, endpoint };

    expect(() => decideTelemetry(options)).toThrow(
      expect.objectContaining({ name: 'Error', message }),
    );
  },
);

test.each([{ ratio: 0 }, { ratio: 0.5 }, { ratio: 1 }])(
  'OBS-7 OBS-12 the sample ratio $ratio is accepted',
  ({ ratio }) => {
    const options = {
      enabled: true,
      endpoint: ENDPOINT,
      sampleRatio: ratio,
    };

    const decision = decideTelemetry(options);

    expect(decision?.ratio).toBe(ratio);
  },
);

test.each([
  { ratio: -0.001 },
  { ratio: 1.001 },
  { ratio: 2 },
  { ratio: Number.NaN },
])('OBS-7 OBS-12 the sample ratio $ratio is refused', ({ ratio }) => {
  const options = { enabled: true, endpoint: ENDPOINT, sampleRatio: ratio };

  expect(() => decideTelemetry(options)).toThrow(
    expect.objectContaining({
      message: 'Telemetry sample ratio must be within 0..1.',
    }),
  );
});
