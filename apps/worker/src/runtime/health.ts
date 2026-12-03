/** Local Pod-network health endpoints. Fixed empty 200/503 responses; no Service. */
import { createServer, type Server } from 'node:http';

export const HEALTH_PORT = 3003;
export const HEALTH_HOST = '0.0.0.0';

export interface HealthProbe {
  /** Inactive scaffold finished initializing. */
  startup(): boolean;
  /** No workloads are configured. */
  ready(): boolean;
  /** Process responsiveness only. */
  live(): boolean;
}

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

export type HealthServerFactory = (probe: HealthProbe) => HealthServer;

export function createHealthServer(
  probe: HealthProbe,
  port: number = HEALTH_PORT,
  host: string = HEALTH_HOST,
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
  return {
    server,
    listen: () =>
      new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          resolve();
        });
      }),
    close: () =>
      new Promise<void>((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}