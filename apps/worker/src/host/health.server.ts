import {
  createServer as createHttpServer,
  type Server,
  type ServerResponse,
} from 'node:http';

export interface HealthProbes {
  live(): boolean;
  started(): boolean;
  /** Rejects or answers false while the process cannot take work. */
  ready(): Promise<boolean>;
}

/** The health surface over HTTP. */
export class HealthServer {
  /** The health surface, not yet listening. */
  createServer(probes: HealthProbes, readyTimeoutMs: number): Server {
    const checks: Record<string, () => boolean | Promise<boolean>> = {
      '/livez': () => probes.live(),
      '/startupz': () => probes.started(),
      '/readyz': () => this.withinTime(probes.ready(), readyTimeoutMs),
    };
    return createHttpServer((request, response) => {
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
        this.finish(response, status);
      })().catch(() => {
        this.finish(response, 503);
      });
    });
  }

  async listen(
    probes: HealthProbes,
    host: string,
    port: number,
    readyTimeoutMs: number,
  ): Promise<Server> {
    const server = this.createServer(probes, readyTimeoutMs);
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, resolve);
    });
    return server;
  }

  /** A check that has not answered in time is not ready; it is left to finish on its own. */
  private async withinTime(
    check: Promise<boolean>,
    ms: number,
  ): Promise<boolean> {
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

  private finish(response: ServerResponse, status: number): void {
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
  }
}
