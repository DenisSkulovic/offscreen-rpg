import { expect, test } from 'vitest';

import { telemetryEnvSchema } from './telemetry-config.schema.js';

function isAccepted(env: Record<string, string>): boolean {
  return telemetryEnvSchema.safeParse(env).success;
}

test.each([
  { level: 'fatal' },
  { level: 'error' },
  { level: 'warn' },
  { level: 'info' },
  { level: 'debug' },
  { level: 'trace' },
])('OBS-3 LOG_LEVEL "$level" is accepted', ({ level }) => {
  const accepted = isAccepted({ LOG_LEVEL: level });

  expect(accepted).toBe(true);
});

test.each([{ level: 'silent' }, { level: 'INFO' }, { level: '' }])(
  'OBS-3 LOG_LEVEL "$level" is refused',
  ({ level }) => {
    const accepted = isAccepted({ LOG_LEVEL: level });

    expect(accepted).toBe(false);
  },
);

test.each([
  { value: 'true', accepted: true },
  { value: 'false', accepted: true },
  { value: '1', accepted: false },
  { value: 'FALSE', accepted: false },
  { value: '', accepted: false },
])(
  'OBS-3 OTEL_SDK_DISABLED "$value" is accepted: $accepted',
  ({ value, accepted }) => {
    const answer = isAccepted({ OTEL_SDK_DISABLED: value });

    expect(answer).toBe(accepted);
  },
);

test('OBS-3 an empty endpoint is refused', () => {
  const accepted = isAccepted({ OTEL_EXPORTER_OTLP_ENDPOINT: '' });

  expect(accepted).toBe(false);
});

test.each([
  { name: 'd', accepted: true },
  { name: 'd'.repeat(64), accepted: true },
  { name: '', accepted: false },
  { name: 'd'.repeat(65), accepted: false },
])(
  'OBS-3 the deployment name "$name" is accepted: $accepted',
  ({ name, accepted }) => {
    const answer = isAccepted({ DEPLOYMENT_ENVIRONMENT: name });

    expect(answer).toBe(accepted);
  },
);
