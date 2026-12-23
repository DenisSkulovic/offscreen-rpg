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
export class ConnectionDrain {
  private readonly inFlight = new Map<Socket, Set<ServerResponse>>();
  private draining = false;

  constructor(private readonly server: Server) {}

  /** Tracks the server's connections and responses, and starts the drain when it closes. */
  watch(): void {
    // Over TLS a request arrives on the encrypted socket, not the TCP connection under it.
    this.server.on(
      this.server instanceof TlsServer ? 'secureConnection' : 'connection',
      (socket: Socket) => {
        this.track(socket);
      },
    );
    this.server.on('request', (req: IncomingMessage, res: ServerResponse) => {
      this.admit(req.socket, res);
    });
    const close = this.server.close.bind(this.server);
    this.server.close = (callback) => {
      this.drain();
      return close(callback);
    };
  }

  private track(socket: Socket): void {
    this.inFlight.set(socket, new Set());
    socket.once('close', () => this.inFlight.delete(socket));
    // A handshake can finish after the drain began.
    this.release(socket);
  }

  private admit(socket: Socket, res: ServerResponse): void {
    const responses = this.inFlight.get(socket);
    if (!responses) {
      return;
    }
    responses.add(res);
    res.once('close', () => {
      responses.delete(res);
      this.release(socket);
    });
  }

  private drain(): void {
    this.draining = true;
    for (const [socket, responses] of this.inFlight) {
      // Node closes the connection after the response that says so, so only the last one may.
      const last = [...responses].at(-1);
      if (last && !last.headersSent) {
        last.setHeader('connection', 'close');
      }
      this.release(socket);
    }
  }

  private release(socket: Socket): void {
    if (this.draining && this.inFlight.get(socket)?.size === 0) {
      // Flushes what was written, without waiting for a client that keeps its side open.
      socket.end(() => socket.destroy());
    }
  }
}
