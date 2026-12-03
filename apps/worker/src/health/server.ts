/** Local Pod-network health endpoints. Fixed empty 200/503 responses; no Service. */
import { createServer, type Server } from 'node:http';
import type { LookupOptions } from 'node:dns';

export interface HealthProbe {
  /** Inactive scaffold finished initializing. */
  startup(): boolean;
  /** No workloads are configured. */
  ready(): boolean;
  /** Process responsiveness only. */
  live(): boolean;
}

export type HealthListenOptions = {
  readonly lookup?: (
    hostname: string,
    options: LookupOptions,
    callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void,
  ) => void;
};

/** Pure routing: returns the status code for a request. */
export function healthCode(method: string | undefined, url: string | undefined, probe: HealthProbe): number {
  if (method !== 'GET') return 404;
  switch (url) {
    case '/startup':
      return probe.startup() ? 200 : 503;
    case '/ready':
      return probe.ready() ? 200 : 503;
    case '/live':
      return probe.live() ? 200 : 503;
    default:
      return 404;
  }
}

export interface HealthServer {
  listen(): Promise<void>;
  close(): Promise<void>;
}

export type HealthServerFactory = (probe: HealthProbe, host: string, port: number) => HealthServer;

function isBenignCloseError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === 'ERR_SERVER_NOT_RUNNING';
}

export function createHealthServer(
  probe: HealthProbe,
  host: string,
  port: number,
  listenOptions?: HealthListenOptions,
): HealthServer & { server: Server } {
  const server = createServer((request, response) => {
    let code = 503;
    try {
      code = healthCode(request.method, request.url, probe);
    } catch {
      code = 503;
    }
    response.writeHead(code, { 'content-length': '0', 'cache-control': 'no-store' });
    response.end();
  });
  server.keepAliveTimeout = 1000;

  let cancelPendingListen: ((error: unknown) => void) | undefined;

  return {
    server,
    listen: () =>
      new Promise<void>((resolve, reject) => {
        let settled = false;
        const settle = (result: 'resolve' | 'reject', reason?: unknown): void => {
          if (settled) return;
          settled = true;
          server.off('error', onError);
          server.off('listening', onListening);
          cancelPendingListen = undefined;
          if (result === 'resolve') resolve();
          else reject(reason);
        };
        const onError = (error: Error): void => settle('reject', error);
        const onListening = (): void => settle('resolve');
        cancelPendingListen = (error) => settle('reject', error);

        const startBind = (bindHost: string): void => {
          server.once('error', onError);
          server.once('listening', onListening);
          server.listen(port, bindHost);
        };

        if (listenOptions?.lookup !== undefined) {
          listenOptions.lookup(host, {}, (error, address) => {
            if (settled) return;
            if (error !== null) {
              settle('reject', error);
              return;
            }
            cancelPendingListen = (reason) => settle('reject', reason);
            startBind(address);
          });
          return;
        }

        startBind(host);
      }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        cancelPendingListen?.(
          Object.assign(new Error('Server is not running.'), { code: 'ERR_SERVER_NOT_RUNNING' }),
        );
        server.close((error) => {
          if (error !== undefined && error !== null && !isBenignCloseError(error)) {
            reject(error);
            return;
          }
          resolve();
        });
        if (server.listening) server.closeAllConnections();
      }),
  };
}