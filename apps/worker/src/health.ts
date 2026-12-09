import { createServer, type ServerResponse } from 'node:http';

export interface HealthProbes {
  live(): boolean;
  started(): boolean;
  /** Rejects or answers false while the process cannot take work. */
  ready(): Promise<boolean>;
}

export async function listenHealth(
  probes: HealthProbes,
  host: string,
  port: number,
) {
  const checks: Record<string, () => boolean | Promise<boolean>> = {
    '/livez': () => probes.live(),
    '/startupz': () => probes.started(),
    '/readyz': () => probes.ready(),
  };
  const finish = (response: ServerResponse, status: number) => {
    if (response.writableEnded || response.headersSent) {
      return;
    }
    try {
      response.writeHead(status);
      response.end();
    } catch {
      if (!response.writableEnded) {
        response.destroy();
      }
    }
  };
  const server = createServer((request, response) => {
    const check = checks[request.url ?? ''];
    void (async () => {
      let status = 404;
      if (check !== undefined) {
        try {
          status = (await check()) ? 200 : 503;
        } catch {
          status = 503;
        }
      }
      finish(response, status);
    })().catch(() => {
      finish(response, 503);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  return server;
}
