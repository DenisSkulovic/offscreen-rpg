// The built Worker process and a Temporal development server of its own, as integration cases run
// them. Both end with the case.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { TestContext } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { env } from './env.ts';

const main = fileURLToPath(new URL('../../dist/main.js', import.meta.url));
const script = fileURLToPath(new URL('script.mjs', import.meta.url));

export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  server.close();
  await once(server, 'close');
  return address.port;
}

/** Waits until `answer` gives `expected`, for at most `seconds`. */
export async function becomes(
  answer: () => Promise<unknown>,
  expected: unknown,
  seconds: number,
): Promise<void> {
  const end = Date.now() + seconds * 1000;
  let last: unknown;
  while (Date.now() < end) {
    last = await answer().catch(() => undefined);
    if (last === expected) {
      return;
    }
    await pause(50);
  }
  assert.equal(last, expected);
}

/** A Temporal server started for this case. */
export async function startTemporal(t: TestContext) {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(cli, 'start the services: scripts/test-services.sh start');
  const port = String(await freePort());
  const server = spawn(
    cli,
    ['server', 'start-dev', '--headless', '--ip', '127.0.0.1', '--port', port],
    { stdio: 'ignore' },
  );
  const kill = () => server.kill('SIGKILL');
  t.after(kill);
  return { address: `127.0.0.1:${port}`, kill };
}

/** The built Story Play Worker: its readiness, its exit code and what it has printed. */
export async function startWorker(
  t: TestContext,
  settings: Readonly<Record<string, string>>,
) {
  const port = String(await freePort());
  const worker = spawn(process.execPath, [main], {
    env: {
      ...env,
      MODELS_SCRIPT_MODULE: script,
      HEALTH_PORT: port,
      ...settings,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  worker.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
  worker.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
  t.after(() => worker.kill('SIGKILL'));
  const exited = once(worker, 'close').then(([code]) => code as unknown);
  return {
    exited,
    printed: () => ({ stdout, stderr }),
    signal: (name: 'SIGTERM' | 'SIGINT') => worker.kill(name),
    isRunning: () => worker.exitCode === null && worker.signalCode === null,
    ready: async () => (await fetch(`http://127.0.0.1:${port}/readyz`)).status,
  };
}
