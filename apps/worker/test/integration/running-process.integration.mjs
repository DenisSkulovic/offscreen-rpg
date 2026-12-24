// The built process beside a real Temporal server and database: it serves, it notices a lost
// database, and it stops on a signal; nothing Temporal's own Core has to say reaches stdout.
// Needs TEMPORAL_CLI (absolute path) and DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const main = fileURLToPath(new URL('../../dist/main.js', import.meta.url));
const script = fileURLToPath(
  new URL('../fixtures/script.mjs', import.meta.url),
);
const { TEMPORAL_CLI: cli, DB_TEST_ADMIN_URL: databaseUrl } = process.env;

/** A port of this machine that reaches `target`, until it is cut. */
async function relay(target) {
  const open = new Set();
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
  return {
    port: server.address().port,
    cut() {
      server.close();
      for (const socket of open) socket.destroy();
    },
  };
}

const freePort = async () => {
  const { port, cut } = await relay(new URL('http://127.0.0.1:1'));
  cut();
  return port;
};

/** Waits until `answer` gives `expected`, for at most `seconds`. */
async function becomes(answer, expected, seconds) {
  const end = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < end) {
    last = await answer().catch(() => undefined);
    if (last === expected) return;
    await delay(100);
  }
  assert.equal(last, expected);
}

test(
  'WRK-14 WRK-22 WRK-35: a started role is ready while its database answers, stops on a signal, and prints only fixed records',
  { timeout: 90_000 },
  async (t) => {
    assert.ok(
      cli && databaseUrl,
      'start the services: scripts/test-services.sh start',
    );
    const temporalPort = await freePort();
    const healthPort = await freePort();
    const temporal = spawn(
      cli,
      `server start-dev --headless --ip 127.0.0.1 --port ${temporalPort}`.split(
        ' ',
      ),
      { stdio: 'ignore' },
    );
    const database = await relay(new URL(databaseUrl));
    const url = new URL(databaseUrl);
    url.port = String(database.port);
    const worker = spawn(process.execPath, [main], {
      env: {
        WORKER_ROLE: 'story-play',
        OFFSCREEN_DEPLOYMENT: 'development-poc',
        TEMPORAL_ADDRESS: `127.0.0.1:${temporalPort}`,
        TEMPORAL_NAMESPACE: 'default',
        TEMPORAL_TASK_QUEUE: 'story-play',
        WORKER_DEPLOYMENT_NAME: 'story-play',
        WORKER_BUILD_ID: 'test',
        HEALTH_PORT: String(healthPort),
        OBJECT_STORAGE_BUCKET: 'bucket',
        OBJECT_STORAGE_REGION: 'local',
        PAYLOAD_CODEC_KEYS: JSON.stringify({
          current: { id: 'k1', key: Buffer.alloc(32).toString('base64url') },
        }),
        WRITER_ROUTES: JSON.stringify({
          scripted: {
            supplier: 'scripted',
            providerId: 'p',
            modelId: 'm',
            endpoint: 'https://provider.invalid/v1/chat/completions',
            unitPrices: {
              inputMicrousdPerMillionTokens: '1',
              outputMicrousdPerMillionTokens: '1',
            },
            maxOutputTokensPerStep: 65536,
            capMicrousd: { opening: '1', continuation: '1' },
          },
        }),
        MODELS_SCRIPT_MODULE: script,
        DATABASE_URL: url.href,
      },
    });
    t.after(() => {
      worker.kill('SIGKILL');
      temporal.kill('SIGKILL');
      database.cut();
    });
    const exited = once(worker, 'exit');
    let stdout = '';
    let stderr = '';
    worker.stdout.on('data', (chunk) => (stdout += chunk));
    worker.stderr.on('data', (chunk) => (stderr += chunk));
    const ready = async () =>
      (await fetch(`http://127.0.0.1:${healthPort}/readyz`)).status;

    await becomes(ready, 200, 40);
    database.cut();
    await becomes(ready, 503, 10);
    // Without its server, Core retries its calls and logs each one that keeps failing.
    temporal.kill('SIGKILL');
    await becomes(async () => /Temporal Core/.test(stderr), true, 30);
    worker.kill('SIGTERM');
    const [code] = await exited;

    const records = stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.ok(records.some(({ msg }) => msg === 'worker starting'));
    assert.match(stderr, /Temporal Core .*temporalio_client/s);
    assert.doesNotMatch(stdout + stderr, /Status \{|error=|127\.0\.0\.1/);
    assert.equal(code, 0);
  },
);
