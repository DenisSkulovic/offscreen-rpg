// W6-11 T01 step 4. Loopback-only rules, and a `--import` preload for every stack Node process.
// The preload installs only when OFFSCREEN_E2E_EGRESS_LOG is set. Erasable TypeScript, built-ins only.
// Limits: native clients that do not use `node:net` (the Temporal Rust core) and UDP are not covered.
import { appendFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';

export function isLoopbackHost(host: string): boolean {
  const name = host.toLowerCase().replace(/^\[|\]$/g, '');
  return (
    name === 'localhost' ||
    name === '::1' ||
    (net.isIPv4(name) && name.startsWith('127.'))
  );
}

export interface HostAlias {
  readonly from: string;
  readonly host: string;
  readonly port: number;
}

/** `name:port=127.0.0.1:port`. Stands in for cluster DNS (web's production binding is `game-api:3001`). */
export function parseAlias(value: string | undefined): HostAlias | undefined {
  const match =
    value === undefined
      ? null
      : /^([a-z0-9-]+:\d+)=(127\.0\.0\.1):(\d+)$/.exec(value);
  const [, from, host, port] = match ?? [];
  return from !== undefined && host !== undefined && port !== undefined
    ? { from, host, port: Number(port) }
    : undefined;
}

interface ConnectOptions {
  host?: string;
  port?: number | string;
  path?: string;
}

/** Mutates `net.Socket.prototype.connect`, which `net`, `tls`, `fetch`, `pg` and Redis clients all reach. */
export function installEgressGuard(logPath: string, alias?: HostAlias): void {
  const original: unknown = Reflect.get(net.Socket.prototype, 'connect');
  if (typeof original !== 'function') {
    throw new Error('E2E egress guard: net.Socket has no connect');
  }
  const guarded = function (this: net.Socket, ...args: unknown[]): net.Socket {
    // `net.connect` passes one pre-normalized `[options, callback]` array.
    const first = Array.isArray(args[0]) ? (args[0] as unknown[])[0] : args[0];
    let options: ConnectOptions;
    if (typeof first === 'object' && first !== null) {
      options = first;
    } else if (typeof first === 'string' && !/^\d+$/.test(first)) {
      options = { path: first };
    } else {
      options = {
        ...(typeof first === 'number' || typeof first === 'string'
          ? { port: first }
          : {}),
        ...(typeof args[1] === 'string' ? { host: args[1] } : {}),
      };
    }

    if (!options.path) {
      const host = options.host ?? 'localhost';
      const target = `${host}:${String(options.port)}`;
      if (target === alias?.from) {
        options.host = alias.host;
        options.port = alias.port;
      } else if (!isLoopbackHost(host)) {
        appendFileSync(logPath, `${String(process.pid)} ${target}\n`);
        throw new Error(`E2E egress refused: ${target}`);
      }
    }
    Reflect.apply(original, this, args);
    return this;
  };
  net.Socket.prototype.connect = guarded;
}

const NEXT_VERSION_CHECK =
  'https://registry.npmjs.org/-/package/next/dist-tags';

/**
 * `next dev` asks the npm registry for its latest version when a browser connects, and has no
 * setting to turn that off. This answers that one `GET` in the process, saying the installed
 * version is the latest, so nothing is sent. Every other request goes on to the guard.
 */
export function answerNextVersionCheck(installed: string): void {
  const send = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? request?.method ?? 'GET';
    if (method === 'GET' && url === NEXT_VERSION_CHECK) {
      return Promise.resolve(
        Response.json({ latest: installed, canary: installed }),
      );
    }
    return send(input, init);
  };
}

const log = process.env.OFFSCREEN_E2E_EGRESS_LOG;
if (log) {
  installEgressGuard(log, parseAlias(process.env.OFFSCREEN_E2E_HOST_ALIAS));
}
// Set only for the `next dev` Web process of the workbench profile.
if (process.env.OFFSCREEN_E2E_ANSWER_NEXT_VERSION_CHECK === '1') {
  const next: unknown = createRequire(import.meta.url)('next/package.json');
  if (
    typeof next !== 'object' ||
    next === null ||
    !('version' in next) ||
    typeof next.version !== 'string'
  ) {
    throw new Error('E2E egress guard: next/package.json has no version');
  }
  answerNextVersionCheck(next.version);
}
