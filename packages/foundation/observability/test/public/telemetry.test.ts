import { trace } from '@opentelemetry/api';
import { expect, test } from 'vitest';

import { createLogger } from '../../src/index.js';
import { startTelemetry } from '../../src/telemetry/telemetry.module.js';
import type { TelemetryOptions } from '../../src/telemetry/telemetry.types.js';
import { stubExporters } from '../fixtures/stub-exporters.js';

const ENDPOINT = 'http://collector.test:4317';

// The factory is wiring, so it has no spec beside it: what it connects is proven here. The
// first cases run first in this file's own process: nothing global is registered before them.

function isRecording(): boolean {
  return trace.getTracer('probe').startSpan('x').isRecording();
}

/** Starts telemetry over stubbed exporters. */
function setup(options: Partial<TelemetryOptions> = {}) {
  const exported = stubExporters();
  const telemetry = startTelemetry({ serviceName: 's', ...options });
  return { exported, telemetry };
}

function endSpans(count: number): void {
  for (let i = 0; i < count; i++) {
    trace
      .getTracer('probe')
      .startSpan(`span-${String(i)}`)
      .end();
  }
}

test.each([
  { given: 'no enabled setting', options: { endpoint: ENDPOINT } },
  {
    given: 'enabled false',
    options: { enabled: false, endpoint: ENDPOINT, traces: true },
  },
  {
    given: 'an unacceptable configuration that is not enabled',
    options: { endpoint: 'ftp://h:1', sampleRatio: 2 },
  },
])(
  'OBS-6 telemetry with $given starts nothing and sends nothing',
  async ({ options }) => {
    const { exported, telemetry } = setup(options);
    endSpans(1);
    createLogger({ serviceName: 's' }, { write: () => void 0 }).info('probe');

    await telemetry.shutdown();

    expect(isRecording()).toBe(false);
    expect(exported.sends).toBe(0);
  },
);

test.each([
  {
    fault: 'an endpoint that is no URL',
    options: { endpoint: 'http://user:hunter2@bad host' },
    message: 'Telemetry endpoint is not a valid URL.',
  },
  {
    fault: 'no endpoint',
    options: {},
    message: 'Telemetry is enabled without an endpoint.',
  },
  {
    fault: 'an ftp endpoint',
    options: { endpoint: 'ftp://hunter2:1' },
    message: 'Telemetry endpoint must be http or https.',
  },
  {
    fault: 'a ratio over 1',
    options: { endpoint: 'http://127.0.0.1:4317', sampleRatio: 2 },
    message: 'Telemetry sample ratio must be within 0..1.',
  },
  {
    fault: 'a ratio that is no number',
    options: { endpoint: 'http://127.0.0.1:4317', sampleRatio: Number.NaN },
    message: 'Telemetry sample ratio must be within 0..1.',
  },
])(
  'OBS-7 enabled telemetry with $fault throws naming the fault and no value',
  ({ options, message }) => {
    expect(() => setup({ enabled: true, traces: true, ...options })).toThrow(
      expect.objectContaining({ name: 'Error', message }),
    );
    expect(isRecording()).toBe(false);
  },
);

test('OBS-8 OBS-12 enabled telemetry exports every trace when no ratio is given', async () => {
  const { exported, telemetry } = setup({
    serviceName: 'probe',
    enabled: true,
    endpoint: ENDPOINT,
    traces: true,
  });

  endSpans(20);
  await telemetry.shutdown();

  expect(exported.spans).toHaveLength(20);
});
