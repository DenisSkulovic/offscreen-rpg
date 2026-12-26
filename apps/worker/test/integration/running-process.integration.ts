// The built process beside a real Temporal server and database, and what it does when it loses
// either. Needs TEMPORAL_CLI (absolute path) and DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { connect, createServer, type Socket } from 'node:net';
import { once } from 'node:events';
import { beforeEach, onTestFinished, test } from 'vitest';
import { recordsOf } from '../fixtures/logger.js';
import {
  becomes,
  startTemporal,
  startWorker,
} from '../fixtures/running-worker.js';

const databaseUrl = process.env.DB_TEST_ADMIN_URL ?? '';
const signalOnLoad = new URL('../fixtures/signal-on-load.ts', import.meta.url);

/** A port of this machine that reaches `target`, until it is cut. */
async function relay(target: URL) {
  const open = new Set<Socket>();
  const server = createServer((inbound) => {
    const outbound = connect(Number(target.port), target.hostname);
    for (const socket of [inbound, outbound]) {
      open.add(socket);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => open.delete(socket));
    }
    inbound.pipe(outbound).pipe(inbound);
  });
  await once(server.listen(0, '127.0.0.1'), 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  return {
    port: address.port,
    cut() {
      server.close();
      for (const socket of open) {
        socket.destroy();
      }
    },
  };
}

let worker: Awaited<ReturnType<typeof startWorker>>;
let temporal: Awaited<ReturnType<typeof startTemporal>>;
let database: Awaited<ReturnType<typeof relay>>;

/** A ready Worker for each case, which ends with it. */
beforeEach(async () => {
  assert.ok(databaseUrl, 'start the services: scripts/test-services.sh start');
  database = await relay(new URL(databaseUrl));
  onTestFinished(() => {
    database.cut();
  });
  const url = new URL(databaseUrl);
  url.port = String(database.port);
  temporal = await startTemporal();
  worker = await startWorker({
    TEMPORAL_ADDRESS: temporal.address,
    DATABASE_URL: url.href,
  });
  await becomes(worker.ready, 200, 20);
});

test('WRK-76: a Worker told to stop while it starts ends with exit status zero', async () => {
  const starting = await startWorker({
    TEMPORAL_ADDRESS: temporal.address,
    DATABASE_URL: databaseUrl,
  });
  await becomes(
    () =>
      Promise.resolve(starting.printed().stdout.includes('worker starting')),
    true,
    20,
  );
  starting.signal('SIGTERM');
  assert.equal(await starting.exited, 0);
  const records = recordsOf(starting.printed().stdout.trim().split('\n'));
  assert.deepEqual(
    records.map(({ msg }) => msg),
    ['worker starting', 'worker stopped'],
  );
});

test('WRK-18 WRK-76: signals that come while the process still loads end the start with exit status zero', async () => {
  const signalled = await startWorker({
    TEMPORAL_ADDRESS: temporal.address,
    DATABASE_URL: databaseUrl,
    NODE_OPTIONS: `--import=${signalOnLoad.href}`,
  });
  assert.equal(await signalled.exited, 0);
  const records = recordsOf(signalled.printed().stdout.trim().split('\n'));
  assert.deepEqual(
    records.map(({ msg }) => msg),
    ['worker starting', 'worker stopped'],
  );
});

test('WRK-14: a role is not ready once its database is lost', async () => {
  database.cut();
  await becomes(worker.ready, 503, 5);
});

test('WRK-22 WRK-35: a Worker that lost its Temporal server says so in fixed records only, and still stops on a signal', async () => {
  temporal.kill();
  // Core retries its calls and logs each one that keeps failing.
  await becomes(
    () => Promise.resolve(worker.printed().stderr.includes('Temporal Core')),
    true,
    8,
  );
  worker.signal('SIGTERM');
  assert.equal(await worker.exited, 0);
  const { stdout, stderr } = worker.printed();
  const records = recordsOf(stdout.trim().split('\n'));
  assert.deepEqual(
    records.map(({ msg }) => msg),
    ['worker starting', 'worker stopped'],
  );
  assert.match(stderr, /Temporal Core .*temporalio_client/s);
  assert.doesNotMatch(stdout + stderr, /Status \{|error=|127\.0\.0\.1/);
});
