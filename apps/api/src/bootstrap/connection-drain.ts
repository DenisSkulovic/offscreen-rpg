import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { Server as TlsServer } from 'node:tls';

/**
 * Lets the drain end once the admitted requests have (API-58, API-65). Node's `server.close`
 * waits for every connection, and keeps a connection alive after a response that was in flight
 * when the close began; a connection that never sent a request it never closes. From the close
 * on, a connection carrying no request is closed, the last response in flight on a connection
 * tells its client `Connection: close`, and the connection is closed after it. A TLS
 * connection that has not finished its handshake is not tracked.
 */
export function closeConnectionsOnDrain(server: Server): void {
  const inFlight = new Map<Socket, Set<ServerResponse>>();
  let draining = false;
  const release = (socket: Socket) => {
    if (draining && inFlight.get(socket)?.size === 0) {
      // Flushes what was written, without waiting for a client that keeps its side open.
      socket.end(() => socket.destroy());
    }
  };
  // Over TLS a request arrives on the encrypted socket, not the TCP connection under it.
  server.on(
    server instanceof TlsServer ? 'secureConnection' : 'connection',
    (socket: Socket) => {
      inFlight.set(socket, new Set());
      socket.once('close', () => inFlight.delete(socket));
      // A handshake can finish after the drain began.
      release(socket);
    },
  );
  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const responses = inFlight.get(req.socket);
    if (!responses) {
      return;
    }
    responses.add(res);
    res.once('close', () => {
      responses.delete(res);
      release(req.socket);
    });
  });
  const close = server.close.bind(server);
  server.close = (callback) => {
    draining = true;
    for (const [socket, responses] of inFlight) {
      // Node closes the connection after the response that says so, so only the last one may.
      const last = [...responses].at(-1);
      if (last && !last.headersSent) {
        last.setHeader('connection', 'close');
      }
      release(socket);
    }
    return close(callback);
  };
}
