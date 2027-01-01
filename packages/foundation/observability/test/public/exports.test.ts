import * as root from '@offscreen/observability';
import * as agentTracing from '@offscreen/observability/agent-tracing';
import * as config from '@offscreen/observability/config';
import * as poolMetrics from '@offscreen/observability/pool-metrics';
import * as startup from '@offscreen/observability/startup';
import { expect, test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('OBS-36 @offscreen/observability exports exactly createLogger and createStdoutDestination', () => {
  const names = Object.keys(root).sort();

  expect(names).toStrictEqual(['createLogger', 'createStdoutDestination']);
});

test('OBS-36 the config entry exports exactly InvalidTelemetryConfigError and readTelemetryConfig', () => {
  const names = Object.keys(config).sort();

  expect(names).toStrictEqual([
    'InvalidTelemetryConfigError',
    'readTelemetryConfig',
  ]);
});

test('OBS-36 the startup entry exports exactly startTelemetry', () => {
  const names = Object.keys(startup);

  expect(names).toStrictEqual(['startTelemetry']);
});

test('OBS-36 the pool-metrics entry exports exactly withPoolMetrics', () => {
  const names = Object.keys(poolMetrics);

  expect(names).toStrictEqual(['withPoolMetrics']);
});

test('OBS-36 the agent-tracing entry exports exactly startAgentTracing', () => {
  const names = Object.keys(agentTracing);

  expect(names).toStrictEqual(['startAgentTracing']);
});

test('OBS-55 the planned-span entry exports exactly createPlannedSpans', async () => {
  const names = import('@offscreen/observability/planned-span').then(
    Object.keys,
  );

  await expect(names).resolves.toStrictEqual(['createPlannedSpans']);
});

test('OBS-36 the testing entry exports exactly measurements and grpcReceiver', async () => {
  const names = import('@offscreen/observability/testing').then(Object.keys);

  await expect(names).resolves.toStrictEqual(['measurements', 'grpcReceiver']);
});

test('OBS-36 the temporal-starts entry exports exactly TemporalStartCalls', async () => {
  const names = import('@offscreen/observability/temporal-starts').then(
    Object.keys,
  );

  await expect(names).resolves.toStrictEqual(['TemporalStartCalls']);
});
