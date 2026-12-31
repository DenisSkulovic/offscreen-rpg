import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { hostname } from 'node:os';
import { expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { grpcReceiver } from '../../src/testing/otlp-receiver.module.js';

const CHILD = fileURLToPath(new URL('../export-child.ts', import.meta.url));
const UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;

const answer = z.object({ recording: z.boolean() });

const PLANNED_CHILD = fileURLToPath(
  new URL('../planned-span-child.ts', import.meta.url),
);

const plannedAnswer = z.object({
  planned: z.object({
    traceId: z.string(),
    spanId: z.string(),
    startedAtMs: z.number(),
  }),
  spans: z.array(
    z.object({
      name: z.string(),
      traceId: z.string(),
      spanId: z.string(),
      parentSpanId: z.string().optional(),
    }),
  ),
});

/** Runs one process of a work that outlives it; returns the plan and the spans it exported. */
async function runPlanned(input: { endpoint: string; planned?: unknown }) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [PLANNED_CHILD, JSON.stringify(input)],
    { timeout: 20_000, env: { PATH: process.env.PATH } },
  );
  return plannedAnswer.parse(JSON.parse(stdout));
}

/** Runs one application process with this deployment; returns what it exported. */
async function exportOnce(options: { deployment?: string }) {
  const receiver = await grpcReceiver();
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [CHILD, JSON.stringify({ endpoint: receiver.endpoint, ...options })],
    { timeout: 20_000, env: { PATH: process.env.PATH } },
  );
  await receiver.close();
  return {
    ...answer.parse(JSON.parse(stdout)),
    logs: receiver.bodies('logs'),
    metrics: receiver.bodies('metrics'),
    traces: receiver.bodies('traces'),
  };
}

test('OBS-8 OBS-10 enabled export sends logs and runtime metrics, and no spans without traces', async () => {
  const sent = await exportOnce({ deployment: 'development' });
  expect(sent.logs).toMatch(/probe record/);
  expect(sent.metrics).toMatch(/nodejs\.eventloop\.utilization/);
  expect(sent.metrics).toMatch(/v8js\.memory\.heap\.used/);
  expect(sent.traces).toBe('');
  expect(sent.recording).toBe(false);
});

test('OBS-61 OBS-66 the export holds the class of an error only, and a long value cut', async () => {
  const sent = await exportOnce({});
  expect(sent.logs).toMatch(/errorClass[\s\S]*TypeError/);
  expect(sent.logs).toMatch(/v{4096}\[cut\]/);
  expect(sent.logs).not.toMatch(/PRIVATE|v{4097}/);
});

test('OBS-9 every signal carries the service name, a new instance id per start and the deployment only', async () => {
  const [first, second] = await Promise.all([
    exportOnce({ deployment: 'development' }),
    exportOnce({}),
  ]);
  const firstIds = new Set(first.metrics.match(UUID));
  const secondIds = new Set(second.metrics.match(UUID));
  expect(firstIds.size).toBe(1);
  expect(secondIds.size).toBe(1);
  expect([...firstIds]).not.toStrictEqual([...secondIds]);
  const bodies = [first.logs, first.metrics];
  const detected = [
    'host.',
    'process.',
    'os.',
    'container.',
    'telemetry.sdk',
    hostname(),
  ];
  expect(bodies).toStrictEqual([
    expect.stringMatching(/service\.name[\s\S]*probe-service/),
    expect.stringMatching(/service\.name[\s\S]*probe-service/),
  ]);
  expect(bodies).toStrictEqual([
    expect.stringMatching(/service\.instance\.id/),
    expect.stringMatching(/service\.instance\.id/),
  ]);
  expect(bodies).toStrictEqual([
    expect.stringMatching(/deployment\.environment\.name[\s\S]*development/),
    expect.stringMatching(/deployment\.environment\.name[\s\S]*development/),
  ]);
  expect(
    detected.filter((name) => bodies.some((body) => body.includes(name))),
  ).toStrictEqual([]);
  expect(second.metrics).not.toContain('deployment.environment.name');
});

test.todo(
  'OBS-60 a telemetry setting of the environment that is not an option changes nothing',
);
test('OBS-52 OBS-53 a span planned in one process has its children and itself written by others', async () => {
  const receiver = await grpcReceiver();

  const first = await runPlanned({ endpoint: receiver.endpoint });
  const second = await runPlanned({
    endpoint: receiver.endpoint,
    planned: first.planned,
  });
  await receiver.close();

  const { traceId, spanId } = first.planned;
  const written = [...first.spans, ...second.spans].map(
    ({ name, traceId: trace, spanId: number, parentSpanId }) => [
      name,
      trace,
      parentSpanId ?? number,
    ],
  );
  expect(written).toStrictEqual([
    ['first child', traceId, spanId],
    ['second child', traceId, spanId],
    ['planned span', traceId, spanId],
  ]);
  expect(second.spans.at(-1)).not.toHaveProperty('parentSpanId');
  expect(receiver.bodies('traces')).toContain(
    Buffer.from(spanId, 'hex').toString('latin1'),
  );
});

test.todo(
  'OBS-74 a published message carries the trace context of its publishing span',
);
