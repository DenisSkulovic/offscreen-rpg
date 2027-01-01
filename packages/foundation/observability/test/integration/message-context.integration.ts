// A message published by a process with traces on, as the broker keeps it. Needs RABBITMQ_TEST_URL.
import { execFile } from 'node:child_process';
import { expect, test } from 'vitest';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { z } from 'zod';
import { grpcReceiver } from '../../src/testing/otlp-receiver.module.js';

const CHILD = fileURLToPath(new URL('../publish-child.ts', import.meta.url));

const answer = z.object({
  traceId: z.string(),
  headers: z.object({ traceparent: z.string() }),
});

test('OBS-74 a published message carries the trace context of its publishing span', async () => {
  const url = process.env.RABBITMQ_TEST_ADMIN_URL;
  const broker = process.env.RABBITMQ_TEST_URL;
  if (url === undefined || broker === undefined) {
    throw new Error('start the services: scripts/test-services.sh start');
  }
  // The broker of the tests has the virtual hosts of its definitions alone.
  const admin = new URL(url);
  const login = Buffer.from(`${admin.username}:${admin.password}`);
  const manage = async (method: string, path: string, body?: string) => {
    const done = await fetch(`${admin.origin}/api/${path}`, {
      method,
      headers: {
        authorization: `Basic ${login.toString('base64')}`,
        'content-type': 'application/json',
      },
      ...(body !== undefined && { body }),
    });
    expect(done.ok).toBe(true);
  };
  await manage('PUT', 'vhosts/observability-probe');
  await manage(
    'PUT',
    `permissions/observability-probe/${admin.username}`,
    JSON.stringify({ configure: '.*', write: '.*', read: '.*' }),
  );
  const probe = new URL(broker);
  probe.pathname = '/observability-probe';
  const receiver = await grpcReceiver();

  const { stdout } = await promisify(execFile)(
    process.execPath,
    [CHILD, JSON.stringify({ endpoint: receiver.endpoint, url: probe.href })],
    { timeout: 20_000, env: { PATH: process.env.PATH } },
  );

  await receiver.close();
  await manage('DELETE', 'vhosts/observability-probe');
  const { traceId, headers } = answer.parse(JSON.parse(stdout));
  const [, carriedTrace, carriedSpan] = headers.traceparent.split('-');
  expect(carriedTrace).toBe(traceId);
  // The publishing span is the one the instrumentation made, and it is the one exported.
  expect(receiver.bodies('traces')).toContain(
    Buffer.from(carriedSpan ?? '', 'hex').toString('latin1'),
  );
});
