// The built process as an operator starts it, when it cannot serve: it reports so and exits
// nonzero. Needs no service.
import assert from 'node:assert/strict';
import { createServer } from 'node:http2';
import { once } from 'node:events';
import { onTestFinished, test } from 'vitest';
import { database } from '../fixtures/env.js';
import { recordsOf } from '../fixtures/logger.js';
import { startWorker } from '../fixtures/running-worker.js';

/** Starts the Worker with these settings: what it printed until it exited 1. */
async function failedStart(settings: Readonly<Record<string, string>>) {
  const worker = await startWorker({ ...database, ...settings });
  assert.equal(await worker.exited, 1);
  const { stdout, stderr } = worker.printed();
  assert.doesNotMatch(stdout + stderr, /secret-canary/);
  const records = recordsOf(stdout.split('\n').filter(Boolean));
  return { messages: records.map(({ msg }) => msg), stderr };
}

/** A Temporal frontend that denies every call. */
async function denyingTemporal(): Promise<string> {
  const server = createServer();
  server.on('stream', (stream) => {
    stream.respond(
      {
        ':status': 200,
        'content-type': 'application/grpc',
        'grpc-status': '7',
      },
      { endStream: true },
    );
  });
  onTestFinished(() => void server.close());
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return `127.0.0.1:${String(address.port)}`;
}

const failed = ['worker starting', 'worker failed'];
const signalOnLoad = new URL('../fixtures/signal-on-load.ts', import.meta.url);

test('WRK-23 WRK-33: a refused telemetry setting is named, and the process exits 1 before it loads the host', async () => {
  assert.deepEqual(await failedStart({ OTEL_SDK_DISABLED: 'secret-canary' }), {
    messages: [],
    stderr: 'Invalid telemetry configuration: OTEL_SDK_DISABLED\n',
  });
});

test('WRK-2 WRK-34: a refused setting is named, and the process exits 1', async () => {
  assert.deepEqual(await failedStart({ WORKER_ROLE: 'secret-canary' }), {
    messages: failed,
    stderr: 'Invalid Worker configuration: WORKER_ROLE\n',
  });
});

test('WRK-18 WRK-76: signals that come while the process still loads end the start with exit status zero', async () => {
  const worker = await startWorker({
    ...database,
    NODE_OPTIONS: `--import=${signalOnLoad.href}`,
  });
  assert.equal(await worker.exited, 0);
  const records = recordsOf(worker.printed().stdout.trim().split('\n'));
  assert.deepEqual(
    records.map(({ msg }) => msg),
    ['worker starting', 'worker stopped'],
  );
});

// A denied call fails at once; the SDK tries for ten seconds to reach a server that is not there.
test('WRK-23 WRK-25 WRK-34: a role that Temporal denies its connection fails, and the process exits 1', async () => {
  assert.deepEqual(
    await failedStart({ TEMPORAL_ADDRESS: await denyingTemporal() }),
    { messages: failed, stderr: '' },
  );
});
