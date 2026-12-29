// Child processes of the stack: own process group, explicit environment, output to a log file.
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { onExit } from 'signal-exit';

export interface ProcessSpec {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Record<string, string>;
  /** Resolves true once the process serves; polled until the deadline. */
  readonly ready: () => Promise<boolean>;
}

const READY_TIMEOUT_MS = 90_000;
const POLL_MS = 200;
/** How much of its log a process that did not start shows. Its settings are made for the run. */
const LOG_LINES = 40;
const LOG_CHARACTERS = 8_000;

/**
 * A child's environment. Next types `NODE_ENV` as always present in a process environment; a child's
 * is exactly its spec's, so this starts from the typed one, empties it and fills in the spec's keys.
 */
export function processEnv(
  env: Readonly<Record<string, string | undefined>>,
): NodeJS.ProcessEnv {
  const copy = { ...process.env };
  for (const name of Object.keys(copy)) {
    Reflect.deleteProperty(copy, name);
  }
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined) {
      copy[name] = value;
    }
  }
  return copy;
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * A loopback port held for a program that a test starts, as CFG-52 describes; the web application
 * may not import the package that has it. A connection that the listening side closes first keeps
 * the port from whoever asks for any, while a server that names it can listen there.
 */
export async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('E2E harness: the probe server has no TCP address');
  }
  const accepted = new Promise<Socket>((done) => {
    server.once('connection', done);
  });
  const client = connect(address.port, '127.0.0.1');
  const [socket] = await Promise.all([accepted, once(client, 'connect')]);
  socket.end();
  await once(client.resume(), 'close');
  server.close();
  await once(server, 'close');
  return address.port;
}

export async function httpOk(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}

export function run(
  spec: Omit<ProcessSpec, 'ready' | 'name'>,
  output: 'inherit' | 'ignore' = 'inherit',
): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(spec.command, [...spec.args], {
      cwd: spec.cwd,
      env: processEnv(spec.env),
      stdio: output,
    });
    child.on('error', fail);
    child.on('close', (code) => {
      if (code === 0) {
        done();
      } else {
        fail(
          new Error(
            `${spec.command} ${spec.args.join(' ')} exited ${String(code)}`,
          ),
        );
      }
    });
  });
}

export class ManagedProcess {
  private readonly spec: ProcessSpec;
  private readonly logDir: string;
  private child: ChildProcess | undefined;
  private forget: (() => void) | undefined;

  // Plain fields: `services.integration.ts` loads this file with Node's type stripping.
  constructor(spec: ProcessSpec, logDir: string) {
    this.spec = spec;
    this.logDir = logDir;
  }

  get pid(): number | undefined {
    return this.child?.pid;
  }

  private get exited(): boolean {
    return this.child?.exitCode !== null || this.child.signalCode !== null;
  }

  async start(): Promise<void> {
    const logPath = join(this.logDir, `${this.spec.name}.log`);
    const log = openSync(logPath, 'a', 0o600);
    this.child = spawn(this.spec.command, [...this.spec.args], {
      cwd: this.spec.cwd,
      env: processEnv(this.spec.env),
      detached: true,
      stdio: ['ignore', log, log],
    });
    closeSync(log);
    // A run that ends without its teardown (Ctrl-C, an error) takes the process with it.
    this.forget = onExit(this.end);
    let spawnError: Error | undefined;
    this.child.on('error', (error) => {
      spawnError = error;
    });
    const deadline = Date.now() + READY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (spawnError || this.exited) {
        break;
      }
      if (await this.spec.ready()) {
        return;
      }
      await pause(POLL_MS);
    }
    throw this.notReady(logPath, spawnError);
  }

  /** Says what became of the process, and what it printed: its log may be gone with the machine. */
  private notReady(logPath: string, spawnError: Error | undefined): Error {
    const lines = readFileSync(logPath, 'utf8').trimEnd().split('\n');
    const printed = lines.join('')
      ? `The end of its log:\n${lines.slice(-LOG_LINES).join('\n').slice(-LOG_CHARACTERS)}`
      : 'It printed nothing.';
    return new Error(
      `${this.spec.name} did not become ready: ${this.outcome(spawnError)}; see ${logPath}\n${printed}`,
      { cause: spawnError },
    );
  }

  private outcome(spawnError: Error | undefined): string {
    if (spawnError) {
      return `it could not be spawned: ${spawnError.message}`;
    }
    if (!this.exited) {
      return `it gave no answer within ${String(READY_TIMEOUT_MS / 1000)} s`;
    }
    const { exitCode, signalCode } = this.child ?? {};
    return signalCode
      ? `it was ended by ${signalCode}`
      : `it ended with code ${String(exitCode)}`;
  }

  private readonly end = (): void => {
    if (this.child?.pid && !this.exited) {
      process.kill(-this.child.pid, 'SIGKILL');
    }
  };

  /** Ends the process group: a request first, by force once the grace has passed. */
  async stop(graceMs = 30_000): Promise<void> {
    const child = this.child;
    if (!child?.pid || this.exited) {
      return;
    }
    const closed = new Promise<void>((done) =>
      child.once('exit', () => {
        done();
      }),
    );
    process.kill(-child.pid, 'SIGTERM');
    const timer = setTimeout(this.end, graceMs);
    await closed;
    clearTimeout(timer);
    this.forget?.();
  }
}
