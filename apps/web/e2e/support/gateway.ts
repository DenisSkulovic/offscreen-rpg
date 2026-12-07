// The browser's single origin: `/api` to the API, everything else to `next start`. The production web build
// has no rewrites (the deployment gateway owns `/api`), so the harness plays that gateway on loopback.
// Streams without buffering, so SSE passes through.
import { createServer, request, type Server } from 'node:http';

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
          'x-offscreen-client-ip': incoming.socket.remoteAddress ?? '127.0.0.1',
        },
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        outgoing.flushHeaders();
        response.pipe(outgoing);
        response.on('error', () => outgoing.destroy());
      },
    );
    // A killed upstream drops the browser connection, as a fault case needs.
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
