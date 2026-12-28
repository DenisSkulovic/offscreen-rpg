import { createClient, SocketTimeoutError } from 'redis';
import { ConnectionReport } from './connection-report.state.js';
import type { RedisReport } from './connection-report.state.js';

/** The official SDK's client type, as configured here; callers use its commands directly. */
export type RedisClient = ReturnType<CommandClient['createDisconnected']>;

/** The time between two pings, and how long a connection may answer nothing (CA-58). */
interface SilenceLimits {
  readonly heartbeatMs: number;
  readonly idleMs: number;
}

/** What ending a silent connection needs of an SDK client. */
interface Droppable {
  readonly isReady: boolean;
  readonly on: (event: string, listener: () => void) => unknown;
  readonly destroy: () => void;
  readonly connect: () => Promise<unknown>;
}

const COMMAND_DEADLINE_MS = 100;
const QUEUE_LIMIT = 256;
const CONNECT_TIMEOUT_MS = 500;
const RECONNECT_BASE_MS = 50;
const RECONNECT_CAP_MS = 2000;
const RECONNECT_JITTER_MS = 200;
const HEARTBEAT_MS = 10_000;
const IDLE_SOCKET_TIMEOUT_MS = 30_000;

/** Makes the command client of a process, which fails fast instead of waiting on Redis (CA-6 to CA-8). */
export class CommandClient {
  constructor(
    private readonly url: string,
    private readonly report: (word: RedisReport) => undefined,
    private readonly limits: SilenceLimits = {
      heartbeatMs: HEARTBEAT_MS,
      idleMs: IDLE_SOCKET_TIMEOUT_MS,
    },
  ) {}

  /** A disconnected SDK client: the host connects it, checks `isReady` and destroys it. */
  // eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- RedisClient is this inferred type
  createDisconnected() {
    const client = createClient({
      url: this.url,
      disableOfflineQueue: true,
      commandsQueueMaxLength: QUEUE_LIMIT,
      // RESP2 keeps replies plain JavaScript values; Pub/Sub has its own connection anyway.
      RESP: 2,
      // `rejectInFlight` extends the deadline to commands already sent (node-redis 6.4).
      commandOptions: { timeout: COMMAND_DEADLINE_MS, rejectInFlight: true },
      pingInterval: this.limits.heartbeatMs,
      socket: {
        connectTimeout: CONNECT_TIMEOUT_MS,
        socketTimeout: this.limits.idleMs,
        reconnectStrategy: (retries) => this.toReconnectDelay(retries),
      },
    });
    const report = new ConnectionReport(this.report);
    report.follow(client);
    this.endWhenSilent(client, report);
    return client;
  }

  /**
   * The SDK's socket timeout starts anew with every write, so a ping or a command that gets no
   * answer keeps a silent connection alive. Only an answered ping does so here (CA-47).
   */
  private endWhenSilent(client: Droppable, report: ConnectionReport): void {
    let silence: NodeJS.Timeout | undefined;
    const stop = (): void => {
      clearTimeout(silence);
    };
    const wait = (): void => {
      stop();
      silence = setTimeout(() => {
        this.drop(client, report);
      }, this.limits.idleMs).unref();
    };
    client.on('ready', wait);
    client.on('ping-interval', wait);
    client.on('reconnecting', stop);
    client.on('end', stop);
  }

  private drop(client: Droppable, report: ConnectionReport): void {
    if (!client.isReady) {
      return;
    }
    client.destroy();
    // Rejects only when the caller ends the client (CA-48); the report below is then already made.
    client.connect().catch((error: unknown) => {
      report.fail(error);
    });
    // Last, so that a reporter which ends the client is not overruled.
    report.fail(new SocketTimeoutError(this.limits.idleMs));
  }

  private toReconnectDelay(retries: number): number {
    const grown = RECONNECT_BASE_MS * 2 ** Math.min(retries, 6);
    const jitter = Math.floor(Math.random() * RECONNECT_JITTER_MS);
    return Math.min(grown, RECONNECT_CAP_MS) + jitter;
  }
}
