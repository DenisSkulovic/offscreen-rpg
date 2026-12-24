// The browser's single origin: `/api` to the API, everything else to `next start`. The production web build
// has no rewrites (the deployment gateway owns `/api`), so the harness plays that gateway on loopback.
// Streams without buffering, so SSE passes through.
import { createHash } from 'node:crypto';
import { createServer, request, type Server } from 'node:http';

/**
 * The network address the API sees (it trusts this one hop, API-30). Every session comes from its own,
 * as people do: the API limits story starts per address, and all cases share this machine's.
 */
function toClientAddress(cookie: string | undefined): string {
  const session = /session_token=([^;]+)/.exec(cookie ?? '')?.[1] ?? '';
  const [a, b, c] = createHash('sha256').update(session).digest();
  return [10, a, b, c].map(String).join('.');
}

export async function startGateway(
  port: number,
  apiPort: number,
  webPort: number,
): Promise<Server> {
  const server = createServer((incoming, outgoing) => {
    const url = incoming.url ?? '/';
    const target = /^\/api($|\/|\?)/.test(url) ? apiPort : webPort;
    const upstream = request(
      {
        host: '127.0.0.1',
        port: target,
        method: incoming.method,
        path: url,
        headers: {
          ...incoming.headers,
          'x-forwarded-for': toClientAddress(incoming.headers.cookie),
        },
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        outgoing.flushHeaders();
        response.pipe(outgoing);
        response.on('error', () => outgoing.destroy());
      },
    );
    upstream.on('error', () => outgoing.destroy());
    outgoing.on('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  return server;
}
