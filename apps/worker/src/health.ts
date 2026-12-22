import { createServer, type ServerResponse } from 'node:http';

export interface HealthProbes {
  live(): boolean;
  started(): boolean;
  /** Rejects or answers false while the process cannot take work. */
  ready(): Promise<boolean>;
}

/** A check that has not answered in time is not ready; it is left to finish on its own. */
async function withinTime(check: Promise<boolean>, ms: number) {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(resolve, ms, false);
  });
  try {
    return await Promise.race([check, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The health surface, not yet listening. */
export function healthServer(probes: HealthProbes, readyTimeoutMs: number) {
  const checks: Record<string, () => boolean | Promise<boolean>> = {
    '/livez': () => probes.live(),
    '/startupz': () => probes.started(),
    '/readyz': () => withinTime(probes.ready(), readyTimeoutMs),
  };
  const finish = (response: ServerResponse, status: number) => {
    if (response.writableEnded || response.destroyed) {
      return;
    }
    const terminate = () => {
      if (!response.writableEnded && !response.destroyed) {
        response.destroy();
      }
    };
    if (response.headersSent) {
      terminate();
      return;
    }
    try {
      response.writeHead(status);
      response.end();
    } catch {
      terminate();
    }
  };
  return createServer((request, response) => {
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
}

export async function listenHealth(
  probes: HealthProbes,
  host: string,
  port: number,
  readyTimeoutMs: number,
) {
  const server = healthServer(probes, readyTimeoutMs);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  return server;
}
