// The built process beside a real Temporal server and database: it serves, it notices a lost
// database, and it stops on a signal; nothing Temporal's own Core has to say reaches stdout.
// Needs TEMPORAL_CLI (absolute path) and DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { connect, createServer, type Socket } from 'node:net';
import { once } from 'node:events';
import { onTestFinished, test } from 'vitest';
import { recordsOf } from '../fixtures/logger.js';
import {
  becomes,
  startTemporal,
  startWorker,
} from '../fixtures/running-worker.js';

const { TEMPORAL_CLI: cli, DB_TEST_ADMIN_URL: databaseUrl } = process.env;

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

test(
  'WRK-14 WRK-22 WRK-35: a started role is ready while its database answers, stops on a signal, and prints only fixed records',
  { timeout: 90_000 },
  async () => {
    assert.ok(
      cli && databaseUrl,
      'start the services: scripts/test-services.sh start',
    );
    const temporal = await startTemporal();
    const database = await relay(new URL(databaseUrl));
    const url = new URL(databaseUrl);
    url.port = String(database.port);
    onTestFinished(() => {
      database.cut();
    });
    const worker = await startWorker({
      TEMPORAL_ADDRESS: temporal.address,
      DATABASE_URL: url.href,
    });

    await becomes(worker.ready, 200, 40);
    database.cut();
    await becomes(worker.ready, 503, 10);
    // Without its server, Core retries its calls and logs each one that keeps failing.
    temporal.kill();
    await becomes(
      () => Promise.resolve(worker.printed().stderr.includes('Temporal Core')),
      true,
      30,
    );
    worker.signal('SIGTERM');
    assert.equal(await worker.exited, 0);
    const { stdout, stderr } = worker.printed();

    const records = recordsOf(stdout.trim().split('\n'));
    assert.ok(records.some(({ msg }) => msg === 'worker starting'));
    assert.match(stderr, /Temporal Core .*temporalio_client/s);
    assert.doesNotMatch(stdout + stderr, /Status \{|error=|127\.0\.0\.1/);
  },
);
