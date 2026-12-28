// Fake OTLP endpoints for the tests. Protobuf carries names, string values and UUIDs as plain
// bytes, so a test reads what was exported by searching the request bodies.
import { Buffer } from 'node:buffer';
import http from 'node:http';
import { createServer } from 'node:http2';
import type { Server, Socket } from 'node:net';

/** `bodies(signal)` is the text of every `logs`, `metrics` or `traces` request. */
export interface GrpcReceiver extends Receiver {
  readonly bodies: (signal: Signal) => string;
}

/** `requests` holds each body and its headers. */
export interface HttpReceiver extends Receiver {
  readonly requests: readonly {
    readonly headers: http.IncomingHttpHeaders;
    readonly body: string;
  }[];
  readonly bodies: () => string;
}

type Signal = 'logs' | 'metrics' | 'traces';

interface Receiver {
  readonly endpoint: string;
  readonly close: () => Promise<void>;
}

export class OtlpReceiverClient {
  /** Starts `server` on a free loopback port and returns its address. */
  async listen(server: Server): Promise<string> {
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const address = server.address();
    if (address === null || typeof address !== 'object') {
      throw new Error('not listening');
    }
    return `http://127.0.0.1:${String(address.port)}`;
  }

  /** Closes `server`, and first the connections still open. */
  async close(server: Server, sockets: Iterable<Socket> = []): Promise<void> {
    await new Promise<void>((resolve) => {
      for (const socket of sockets) {
        socket.destroy();
      }
      server.close(() => {
        resolve();
      });
    });
  }

  /** An OTLP/gRPC receiver. */
  async grpc(): Promise<GrpcReceiver> {
    const received: Record<Signal, string[]> = {
      logs: [],
      metrics: [],
      traces: [],
    };
    const server = createServer();
    server.on('stream', (stream, headers) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        const signal = this.signalOf(headers[':path'] ?? '');
        received[signal].push(Buffer.concat(chunks).toString('latin1'));
        stream.respond(
          { ':status': 200, 'content-type': 'application/grpc' },
          { waitForTrailers: true },
        );
        stream.on('wantTrailers', () => {
          stream.sendTrailers({ 'grpc-status': '0' });
        });
        stream.end(Buffer.alloc(5));
      });
    });
    return {
      endpoint: await this.listen(server),
      bodies: (signal: Signal) => received[signal].join('\n'),
      close: () => this.close(server),
    };
  }

  /**
   * An OTLP/HTTP trace receiver on loopback. `handler(request, response)` may answer differently;
   * by default every request is accepted.
   */
  async http(
    handler: http.RequestListener = (_request, response) => {
      response.writeHead(200).end();
    },
  ): Promise<HttpReceiver> {
    const requests: HttpReceiver['requests'][number][] = [];
    const sockets = new Set<Socket>();
    const server = http.createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        requests.push({
          headers: request.headers,
          body: Buffer.concat(chunks).toString('latin1'),
        });
        handler(request, response);
      });
    });
    server.on('connection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    return {
      endpoint: `${await this.listen(server)}/v1/traces`,
      requests,
      bodies: () => requests.map(({ body }) => body).join('\n'),
      close: () => this.close(server, sockets),
    };
  }

  private signalOf(path: string): Signal {
    if (path.includes('LogsService')) {
      return 'logs';
    }
    return path.includes('MetricsService') ? 'metrics' : 'traces';
  }
}
