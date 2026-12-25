import { createClient } from 'redis';

/** The official SDK's client type, as configured here; callers use its commands directly. */
export type RedisClient = ReturnType<CommandClient['createDisconnected']>;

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
    private readonly report: () => undefined,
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
      pingInterval: HEARTBEAT_MS,
      socket: {
        connectTimeout: CONNECT_TIMEOUT_MS,
        socketTimeout: IDLE_SOCKET_TIMEOUT_MS,
        reconnectStrategy: (retries) => this.toReconnectDelay(retries),
      },
    });
    client.on('error', () => {
      try {
        this.report();
      } catch {
        // A failing reporter must never escape into the SDK event loop.
      }
    });
    return client;
  }

  private toReconnectDelay(retries: number): number {
    const grown = RECONNECT_BASE_MS * 2 ** Math.min(retries, 6);
    const jitter = Math.floor(Math.random() * RECONNECT_JITTER_MS);
    return Math.min(grown, RECONNECT_CAP_MS) + jitter;
  }
}
