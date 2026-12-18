import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const WEB = path.resolve(__dirname, '../../..');
export const STANDALONE = path.join(WEB, '.next/standalone/apps/web');
const EGRESS_GUARD = path.join(WEB, 'e2e/support/egress-guard.ts');
const CRASH_PRELOAD = path.join(__dirname, 'crash-preload.mjs');

export interface WebServer {
  readonly origin: string;
  readonly process: ChildProcess;
  /** Everything the process wrote to stdout and stderr so far. */
  output(): string;
  /** Resolves with the exit code (or the signal name). */
  readonly exited: Promise<number | string>;
  stop(): Promise<void>;
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Starts the built standalone server as the image runs it. `game-api:3001` reaches the stub API;
 * any other egress is refused by the e2e guard. `env` overrides or removes (undefined) a variable.
 */
export async function startWebServer(
  apiPort: number,
  env: Record<string, string | undefined> = {},
  { waitReady = true }: { waitReady?: boolean } = {},
): Promise<WebServer> {
  const port = await freePort();
  const base: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    NODE_ENV: 'production',
    HOSTNAME: '127.0.0.1',
    PORT: String(port),
    API_INTERNAL_URL: 'http://game-api:3001',
    OFFSCREEN_E2E_EGRESS_LOG: path.join(
      mkdtempSync(path.join(tmpdir(), 'web-server-')),
      'egress.log',
    ),
    OFFSCREEN_E2E_HOST_ALIAS: `game-api:3001=127.0.0.1:${String(apiPort)}`,
    ...env,
  };
  const child = spawn(
    process.execPath,
    ['--import', EGRESS_GUARD, '--import', CRASH_PRELOAD, 'server.js'],
    {
      cwd: STANDALONE,
      env: Object.fromEntries(
        Object.entries(base).filter((entry) => entry[1] !== undefined),
      ) as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const exited = new Promise<number | string>((resolve) =>
    child.on('exit', (code, signal) => {
      resolve(code ?? signal ?? 'unknown');
    }),
  );
  const origin = `http://127.0.0.1:${String(port)}`;
  const server: WebServer = {
    origin,
    process: child,
    output: () => output,
    exited,
    async stop() {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      await exited;
    },
  };
  if (waitReady) {
    await waitUntilLive(server);
  }
  return server;
}

async function waitUntilLive(server: WebServer): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.process.exitCode !== null) {
      throw new Error(`Web exited during startup:\n${server.output()}`);
    }
    try {
      const response = await fetch(`${server.origin}/healthz/live`);
      if (response.ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Web did not become live:\n${server.output()}`);
}
