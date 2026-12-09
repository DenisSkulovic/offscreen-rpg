// Loopback plaintext PostgreSQL wire proxy that injects an actual lost COMMIT
// acknowledgement. Disposable test targets only: no TLS, no secrets, no raw frame logging.
import { createServer, connect, type Server, type Socket } from 'node:net';

export type CommitFault = 'before-server' | 'after-server';

export interface ProxyEvidence {
  /** Which fault fired, if any. */
  fired: CommitFault | undefined;
  /** The backend's complete CommandComplete "COMMIT" frame was received before the cut. */
  sawCommandComplete: boolean;
  /** Message type letters only, for diagnosing unsupported framing. */
  unsupported: string | undefined;
  /** Count of simple-query COMMIT frames seen on authenticated connections. */
  commitsSeen: number;
}

interface Frame {
  readonly type: string; // '' for the untyped startup message
  readonly raw: Buffer;
  readonly payload: Buffer;
}

/** Incremental PostgreSQL framing over arbitrary TCP chunk boundaries. */
class FrameReader {
  #buffer: Buffer = Buffer.alloc(0);
  #startup: boolean;
  constructor(startup: boolean) {
    this.#startup = startup;
  }
  push(chunk: Buffer): Frame[] {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    const frames: Frame[] = [];
    for (;;) {
      const head = this.#startup ? 0 : 1;
      if (this.#buffer.length < head + 4) {
        break;
      }
      const length = this.#buffer.readUInt32BE(head);
      if (length < 4 || this.#buffer.length < head + length) {
        break;
      }
      const raw = this.#buffer.subarray(0, head + length);
      frames.push({
        type: this.#startup ? '' : raw.toString('latin1', 0, 1),
        raw: Buffer.from(raw),
        payload: Buffer.from(raw.subarray(head + 4)),
      });
      this.#buffer = this.#buffer.subarray(head + length);
      this.#startup = false;
    }
    return frames;
  }
}

const COMMIT_TEXT = /^\s*commit\s*;?\s*$/i;

export class CommitFaultProxy {
  readonly evidence: ProxyEvidence = {
    fired: undefined,
    sawCommandComplete: false,
    unsupported: undefined,
    commitsSeen: 0,
  };
  #armed: CommitFault | undefined;
  readonly #sockets = new Set<Socket>();
  readonly #server: Server;

  private constructor(upstreamHost: string, upstreamPort: number) {
    this.#server = createServer((client) =>
      this.#accept(client, upstreamHost, upstreamPort),
    );
  }

  static async start(upstream: {
    host: string;
    port: number;
  }): Promise<CommitFaultProxy> {
    if (!['127.0.0.1', 'localhost', '::1'].includes(upstream.host)) {
      throw new Error('proxy upstream must be loopback');
    }
    const proxy = new CommitFaultProxy(upstream.host, upstream.port);
    await new Promise<void>((done) =>
      proxy.#server.listen(0, '127.0.0.1', done),
    );
    return proxy;
  }

  get port(): number {
    const address = this.#server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('proxy not listening');
    }
    return address.port;
  }

  /** Exactly the next simple-query COMMIT on an authenticated connection. One shot. */
  arm(fault: CommitFault): void {
    this.#armed = fault;
    this.evidence.fired = undefined;
    this.evidence.sawCommandComplete = false;
    this.evidence.unsupported = undefined;
  }

  #accept(client: Socket, host: string, port: number): void {
    const server = connect(port, host);
    this.#sockets.add(client).add(server);
    const fromClient = new FrameReader(true);
    const fromServer = new FrameReader(false);
    let authenticated = false;
    let cutAfterComplete = false;
    let dead = false;
    const kill = () => {
      dead = true;
      client.destroy();
      server.destroy();
    };
    client.on('data', (chunk) => {
      if (dead) {
        return;
      }
      for (const frame of fromClient.push(chunk)) {
        if (dead) {
          return;
        }
        if (authenticated && this.#armed !== undefined) {
          if (
            frame.type === 'P' &&
            COMMIT_TEXT.test(
              frame.payload.toString('utf8').split('\0')[1] ?? '',
            )
          ) {
            this.evidence.unsupported = 'extended-protocol COMMIT (P)';
          }
          if (
            frame.type === 'Q' &&
            COMMIT_TEXT.test(frame.payload.toString('utf8').replace(/\0$/, ''))
          ) {
            this.evidence.commitsSeen += 1;
            const fault = this.#armed;
            this.#armed = undefined;
            this.evidence.fired = fault;
            if (fault === 'before-server') {
              kill(); // server never sees COMMIT
              return;
            }
            cutAfterComplete = true;
          }
        }
        server.write(frame.raw);
      }
    });
    server.on('data', (chunk) => {
      if (dead) {
        return;
      }
      for (const frame of fromServer.push(chunk)) {
        if (frame.type === 'Z') {
          authenticated = true;
        }
        if (
          cutAfterComplete &&
          frame.type === 'C' &&
          frame.payload.equals(Buffer.from('COMMIT\0'))
        ) {
          this.evidence.sawCommandComplete = true;
          kill(); // neither CommandComplete nor ReadyForQuery reaches the client
          return;
        }
        client.write(frame.raw);
      }
    });
    for (const socket of [client, server]) {
      socket.on('error', () => kill());
      socket.on('close', () => kill());
    }
  }

  async close(): Promise<void> {
    for (const socket of this.#sockets) {
      socket.destroy();
    }
    await new Promise((done) => this.#server.close(done));
  }
}
