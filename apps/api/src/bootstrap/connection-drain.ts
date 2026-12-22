import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

/**
 * Lets the drain end once the admitted requests have (API-58, API-65). Node's `server.close`
 * waits for every connection, and keeps a connection alive after a response that was in flight
 * when the close began; a connection that never sent a request it never closes. From the close
 * on, a connection carrying no request is closed, a response not yet started tells its client
 * `Connection: close`, and a connection whose last response ends is closed after it.
 */
export function closeConnectionsOnDrain(server: Server): void {
  const inFlight = new Map<Socket, Set<ServerResponse>>();
  let draining = false;
  const release = (socket: Socket) => {
    if (draining && inFlight.get(socket)?.size === 0) {
      socket.end();
    }
  };
  server.on('connection', (socket: Socket) => {
    inFlight.set(socket, new Set());
    socket.once('close', () => inFlight.delete(socket));
  });
  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const responses = inFlight.get(req.socket);
    if (!responses) {
      return;
    }
    responses.add(res);
    if (draining) {
      res.setHeader('connection', 'close');
    }
    res.once('close', () => {
      responses.delete(res);
      release(req.socket);
    });
  });
  const close = server.close.bind(server);
  server.close = (callback) => {
    draining = true;
    for (const [socket, responses] of inFlight) {
      for (const res of responses) {
        if (!res.headersSent) {
          res.setHeader('connection', 'close');
        }
      }
      release(socket);
    }
    return close(callback);
  };
}
