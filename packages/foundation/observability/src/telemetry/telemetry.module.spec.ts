import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trace } from '@opentelemetry/api';
import { stubExporters } from '../../test/fixtures/stub-exporters.js';
import { createLogger } from '../logging/logger.module.js';
import { startTelemetry } from './telemetry.module.js';
import type { TelemetryOptions } from './telemetry.types.js';

const ENDPOINT = 'http://collector.test:4317';
const recording = () => trace.getTracer('probe').startSpan('x').isRecording();

// Runs first in this file's own process: nothing global is registered before it.
test('OBS-6 telemetry that is not enabled starts nothing and sends nothing', async () => {
  const exported = stubExporters();
  for (const options of [
    { serviceName: 's', endpoint: ENDPOINT },
    { serviceName: 's', enabled: false, endpoint: ENDPOINT, traces: true },
    { serviceName: 's', endpoint: 'ftp://h:1', sampleRatio: 2 },
  ]) {
    const telemetry = startTelemetry(options);
    trace.getTracer('probe').startSpan('probe').end();
    createLogger({ serviceName: 's' }, { write: () => void 0 }).info('probe');
    await telemetry.shutdown();
  }
  assert.equal(recording(), false);
  assert.equal(exported.sends, 0);
});

test('OBS-7 enabled but invalid configuration throws naming the fault and no value', () => {
  const secret = 'http://user:hunter2@bad host';
  const cases: [Partial<TelemetryOptions>, RegExp][] = [
    [{ endpoint: secret }, /endpoint/],
    [{}, /endpoint/],
    [{ endpoint: 'ftp://hunter2:1' }, /http or https/],
    [{ endpoint: 'http://127.0.0.1:4317', sampleRatio: 2 }, /sample ratio/],
    [
      { endpoint: 'http://127.0.0.1:4317', sampleRatio: Number.NaN },
      /sample ratio/,
    ],
  ];
  for (const [options, fault] of cases) {
    assert.throws(
      () =>
        startTelemetry({
          serviceName: 's',
          enabled: true,
          traces: true,
          ...options,
        }),
      (error: Error) =>
        fault.test(error.message) && !error.message.includes('hunter2'),
    );
  }
  assert.equal(recording(), false);
});

test('OBS-13 telemetry that cannot start returns with export off, one fixed stderr line and no throw', async (t) => {
  const written: string[] = [];
  const stderr = t.mock.method(process.stderr, 'write', (chunk: string) => {
    written.push(chunk);
    return true;
  });
  const telemetry = startTelemetry(
    Object.assign<TelemetryOptions, { spanAttributes: number }>(
      {
        serviceName: 's',
        enabled: true,
        endpoint: 'http://127.0.0.1:4317',
        traces: true,
      },
      { spanAttributes: 42 },
    ),
  );
  stderr.mock.restore();
  assert.deepEqual(written, ['telemetry failed to start; export is off\n']);
  assert.equal(recording(), false);
  await telemetry.shutdown();
});

test('OBS-8 OBS-12 enabled telemetry exports every trace when no ratio is given', async () => {
  const exported = stubExporters();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: ENDPOINT,
    traces: true,
  });
  for (let i = 0; i < 20; i++) {
    trace
      .getTracer('probe')
      .startSpan(`span-${String(i)}`)
      .end();
  }
  await telemetry.shutdown();
  assert.equal(exported.spans.length, 20);
});
