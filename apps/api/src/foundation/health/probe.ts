/**
 * Bounded local health probe for the exec-based Kubernetes probes (API-E1-07).
 * Fixed argv `startup|ready|live`; native HTTP GET to the literal loopback
 * listener only. Exit 0 only on an empty 200; everything else is nonzero.
 * No proxy, redirect, body, credential, arbitrary URL or raw output.
 */
import http from 'node:http';

export const PROBE_KINDS = ['startup', 'ready', 'live'] as const;
export type ProbeKind = (typeof PROBE_KINDS)[number];

const HOST = '127.0.0.1';
const PORT = 3004;
export const PROBE_DEADLINE_MS = 800;
const MAX_BODY_BYTES = 0;

export function parseProbeKind(argv: readonly string[]): ProbeKind | null {
  if (argv.length !== 1) return null;
  const kind = argv[0];
  return (PROBE_KINDS as readonly string[]).includes(kind as string) ? (kind as ProbeKind) : null;
}

/** Resolves 0 only for an empty 200 within the absolute deadline. */
export function probe(kind: ProbeKind, deadlineMs: number = PROBE_DEADLINE_MS): Promise<number> {
  return new Promise<number>((resolve) => {
    let settled = false;
    let request: http.ClientRequest | undefined;
    const finish = (code: number): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request?.destroy();
      resolve(code);
    };
    const timer = setTimeout(() => finish(1), deadlineMs);
    try {
      request = http.request(
        {
          host: HOST,
          port: PORT,
          method: 'GET',
          path: `/api/health/${kind}`,
          agent: false,
          headers: { connection: 'close' },
          timeout: deadlineMs,
        },
        (response) => {
          const empty = response.statusCode === 200;
          let received = 0;
          response.on('data', (chunk: Buffer) => {
            received += chunk.length;
            if (received > MAX_BODY_BYTES) {
              response.destroy();
              finish(1);
            }
          });
          response.on('end', () => finish(empty && received === 0 ? 0 : 1));
          response.on('error', () => finish(1));
          response.on('aborted', () => finish(1));
        },
      );
      request.on('timeout', () => finish(1));
      request.on('error', () => finish(1));
      request.end();
    } catch {
      finish(1);
    }
  });
}

/** Guarded CLI entry: no import-time work. */
export async function probeMain(argv: readonly string[]): Promise<number> {
  const kind = parseProbeKind(argv);
  return kind === null ? 2 : probe(kind);
}

import { pathToFileURL } from 'node:url';
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void probeMain(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
