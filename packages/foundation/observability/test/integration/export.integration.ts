import { execFile } from 'node:child_process';
import { hostname } from 'node:os';
import { expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { grpcReceiver } from '../otlp-receivers.js';

const CHILD = fileURLToPath(new URL('../export-child.ts', import.meta.url));
const UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;

const answer = z.object({ recording: z.boolean() });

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
test.todo(
  'OBS-51 a planned span is plain data, and its number follows from its key',
);
test.todo(
  'OBS-52 spans made under a planned span are its children in another process',
);
test.todo(
  'OBS-53 a planned span is written with its number, its start and its real end',
);
test.todo('OBS-54 a planned span is admitted and reduced as every other span');
