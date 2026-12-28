// The built Worker process and a Temporal development server of its own, as integration cases run
// them. Both end with the case.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Connection } from '@temporalio/client';
import { onTestFinished } from 'vitest';
import { env } from './env.js';

const main = fileURLToPath(new URL('../../dist/main.js', import.meta.url));
const script = fileURLToPath(new URL('script.ts', import.meta.url));

/**
 * A port that the system hands to nobody who asks for any port during the next minute, as
 * Temporal's SDK picks one: a connection that the listening side closes first stays in TIME_WAIT,
 * while a server that names the port can still listen there.
 */
async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const accepted = new Promise<Socket>((resolve) =>
    server.once('connection', resolve),
  );
  const client = connect(address.port, '127.0.0.1');
  const socket = await accepted;
  socket.end();
  await once(client.resume(), 'close');
  server.close();
  await once(server, 'close');
  return address.port;
}

/** What a process has printed so far. */
function printedBy(child: ChildProcess) {
  const printed = { stdout: '', stderr: '' };
  child.stdout?.on('data', (chunk: Buffer) => {
    printed.stdout += chunk.toString();
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    printed.stderr += chunk.toString();
  });
  return printed;
}

/** A process that has ended, which no further waiting changes. */
class ProcessEnded extends Error {}

/** Waits until `answer` gives `expected`, for at most `seconds`. */
export async function becomes(
  answer: () => Promise<unknown>,
  expected: unknown,
  seconds: number,
): Promise<void> {
  const end = Date.now() + seconds * 1000;
  let last: unknown;
  while (Date.now() < end) {
    last = await answer().catch((error: unknown) => {
      if (error instanceof ProcessEnded) {
        throw error;
      }
      return undefined;
    });
    if (last === expected) {
      return;
    }
    await pause(50);
  }
  assert.equal(last, expected);
}

/** A Temporal server started for this case. */
export async function startTemporal() {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(cli, 'start the services: scripts/test-services.sh start');
  const port = String(await freePort());
  const server = spawn(
    cli,
    ['server', 'start-dev', '--headless', '--ip', '127.0.0.1', '--port', port],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const printed = printedBy(server);
  const kill = () => server.kill('SIGKILL');
  onTestFinished(() => void kill());
  const address = `127.0.0.1:${port}`;
  await serving(server, address).catch((error: unknown) => {
    throw new Error(
      `Temporal did not serve on ${address}: ${String(error)}\n${printed.stdout}${printed.stderr}`,
      { cause: error },
    );
  });
  return { address, kill };
}

/** Waits until the server answers, within a client's own deadline, unless it ends first. */
async function serving(server: ChildProcess, address: string): Promise<void> {
  const ended = once(server, 'close').then(([code]) => {
    throw new ProcessEnded(`it ended with ${String(code)}`);
  });
  const connection = await Promise.race([
    Connection.connect({ address }),
    ended,
  ]);
  await connection.close();
}

/** The built Story Play Worker: its readiness, its exit code and what it has printed. */
export async function startWorker(settings: Readonly<Record<string, string>>) {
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
  const printed = printedBy(worker);
  onTestFinished(() => void worker.kill('SIGKILL'));
  const exited = once(worker, 'close').then(([code]) => code as unknown);
  /** The status of `/readyz`, unless the Worker ends first: then what it printed. */
  const ready = () =>
    Promise.race([
      fetch(`http://127.0.0.1:${port}/readyz`).then(({ status }) => status),
      exited.then((code) => {
        throw new ProcessEnded(
          `the Worker exited ${String(code)}:\n${printed.stdout}${printed.stderr}`,
        );
      }),
    ]);
  return {
    exited,
    printed: () => ({ ...printed }),
    signal: (name: 'SIGTERM' | 'SIGINT') => worker.kill(name),
    isRunning: () => worker.exitCode === null && worker.signalCode === null,
    ready,
    /** Waits until `/readyz` says 200; a failure tells what the Worker printed until then. */
    serves: (seconds: number) =>
      becomes(ready, 200, seconds).catch((error: unknown) => {
        throw new Error(
          `the Worker did not serve on port ${port} within ${String(seconds)} s: ${String(error)}\n${printed.stdout}${printed.stderr}`,
          { cause: error },
        );
      }),
  };
}
