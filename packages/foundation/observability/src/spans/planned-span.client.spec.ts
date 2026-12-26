import { metrics, trace } from '@opentelemetry/api';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';
import { expect, onTestFinished, test, vi } from 'vitest';

import { stubExporters, textOf } from '../../test/fixtures/stub-exporters.js';
import { NodeSdkClient } from '../telemetry/node-sdk.client.js';
import type { TelemetryOptions } from '../telemetry/telemetry.types.js';
import { PlannedSpanClient } from './planned-span.client.js';

// Telemetry is process-global and this file has its own process. The first case runs before
// anything is started; later ones reset the trace and metric globals.
const ENDPOINT = 'http://collector.test:4317';
/** The first 8 bytes of SHA-256 of `attempt-1`, so no process can answer another. */
const NUMBER_OF_ATTEMPT_1 = '3dafcfaa62183432';
const END = {
  scope: 'probe.scope',
  name: 'planned',
  failed: false,
} as const;

/** Starts the SDK with the import hook left out, over stubbed exporters. */
function setup(options: Partial<TelemetryOptions> = {}, ratio = 1) {
  trace.disable();
  metrics.disable();
  const exported = stubExporters();
  const telemetry = new NodeSdkClient(
    { serviceName: 'probe', esmHook: false, traces: true, ...options },
    ENDPOINT,
    ratio,
  ).start();
  onTestFinished(async () => {
    await telemetry.shutdown();
  });
  const spans = new PlannedSpanClient();
  const sent = async (): Promise<ReadableSpan[]> => {
    await telemetry.shutdown();
    return exported.spans;
  };
  return { spans, sent, exported };
}

function probe(name: string): void {
  trace.getTracer('probe.scope').startSpan(name).end();
}

test('OBS-29 with telemetry off a span is planned, run under and written without a fault', () => {
  const exported = stubExporters();
  const spans = new PlannedSpanClient();
  const planned = spans.plan('attempt-1');

  const answer = spans.under(planned, () => 'ran');
  spans.write(planned, END);

  expect(answer).toBe('ran');
  expect(planned.spanId).toBe(NUMBER_OF_ATTEMPT_1);
  expect(exported.sends).toBe(0);
});

test('OBS-51 a plan is plain JSON data: a new trace, the start and the number', () => {
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  onTestFinished(() => {
    vi.restoreAllMocks();
  });

  const planned = new PlannedSpanClient().plan('attempt-1');

  expect(JSON.parse(JSON.stringify(planned))).toStrictEqual(planned);
  const { traceId, ...rest } = planned;
  expect(traceId).toMatch(/^[0-9a-f]{32}$/);
  expect(rest).toStrictEqual({
    spanId: NUMBER_OF_ATTEMPT_1,
    startedAtMs: 1_700_000_000_000,
  });
});

test('OBS-51 the number follows from the key alone, and the parent is the active span', () => {
  const { spans } = setup();

  const [active, planned, other] = trace
    .getTracer('probe.scope')
    .startActiveSpan('outer', (span) => {
      const answer = [
        span.spanContext(),
        spans.plan('attempt-1'),
        spans.plan('attempt-2'),
      ] as const;
      span.end();
      return answer;
    });

  expect(planned).toMatchObject({
    traceId: active.traceId,
    parentSpanId: active.spanId,
    spanId: NUMBER_OF_ATTEMPT_1,
  });
  expect(other.spanId).not.toBe(planned.spanId);
});

test('OBS-52 spans made while work runs under a planned span are its children', async () => {
  const { spans, sent } = setup();
  const planned = spans.plan('attempt-1');

  await spans.under(planned, async () => {
    await Promise.resolve();
    probe('child');
  });
  probe('outside');

  const [child, outside] = await sent();
  expect(child?.spanContext().traceId).toBe(planned.traceId);
  expect(child?.parentSpanContext?.spanId).toBe(planned.spanId);
  expect(outside?.parentSpanContext).toBeUndefined();
});

test('OBS-53 a planned span is written under its number, with its start, end, attributes and error', async () => {
  const { spans, sent } = setup();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  onTestFinished(() => {
    clock.mockRestore();
  });
  const planned = spans.plan('attempt-1');
  clock.mockReturnValue(1_700_000_002_500);

  spans.write(planned, {
    ...END,
    failed: true,
    attributes: { 'kept.key': 1 },
  });

  const [span] = await sent();
  expect(span?.spanContext()).toMatchObject({
    traceId: planned.traceId,
    spanId: planned.spanId,
  });
  expect(span).toMatchObject({
    name: 'planned',
    instrumentationScope: { name: 'probe.scope' },
    startTime: [1_700_000_000, 0],
    endTime: [1_700_000_002, 500_000_000],
    attributes: { 'kept.key': 1 },
    status: { code: 2 },
  });
  expect(span?.parentSpanContext).toBeUndefined();
});

test('OBS-53 a planned span with a parent is written under it, twice without a fault, and others keep their own numbers', async () => {
  const { spans, sent } = setup();
  const planned = {
    ...spans.plan('attempt-1'),
    parentSpanId: '00f067aa0ba902b7',
  };

  spans.write(planned, END);
  spans.write(planned, END);
  probe('later');

  const [first, second, later] = await sent();
  expect([
    first?.spanContext().spanId,
    second?.spanContext().spanId,
  ]).toStrictEqual([planned.spanId, planned.spanId]);
  expect(first?.parentSpanContext?.spanId).toBe('00f067aa0ba902b7');
  expect(first?.status.code).toBe(0);
  expect(later?.spanContext().spanId).not.toBe(planned.spanId);
  expect(later?.spanContext().traceId).not.toBe(planned.traceId);
});

test('OBS-53 a plan that begins its trace is written so, also while another span is active', async () => {
  const { spans, sent } = setup();
  const planned = spans.plan('attempt-1');

  trace.getTracer('probe.scope').startActiveSpan('active', (span) => {
    spans.write(planned, END);
    span.end();
  });

  const [written] = await sent();
  expect(written?.name).toBe('planned');
  expect(written?.spanContext().traceId).toBe(planned.traceId);
  expect(written?.parentSpanContext).toBeUndefined();
});

test('OBS-54 a planned span is admitted and reduced as every other span', async () => {
  const { spans, sent } = setup({
    admitSpan: (span) => span.instrumentationScope.name === 'probe.scope',
    spanAttributes: ['kept.key'],
  });
  const attributes = { 'kept.key': 1, 'other.key': 'private words' };

  spans.write(spans.plan('attempt-1'), { ...END, attributes });
  spans.write(spans.plan('attempt-2'), {
    ...END,
    scope: 'other.scope',
    attributes,
  });

  const written = await sent();
  expect(written.map((span) => span.attributes)).toStrictEqual([
    { 'kept.key': 1 },
  ]);
  expect(textOf(written)).not.toContain('private words');
});

test.each([
  { given: 'traces off', options: { traces: false }, ratio: 1 },
  { given: 'a trace that is not sampled', options: {}, ratio: 0 },
])(
  'OBS-54 with $given neither a planned span nor its children are written',
  async ({ options, ratio }) => {
    const { spans, sent } = setup(options, ratio);
    const planned = spans.plan('attempt-1');

    spans.under(planned, () => {
      probe('child');
    });
    spans.write(planned, END);

    expect(await sent()).toStrictEqual([]);
  },
);
