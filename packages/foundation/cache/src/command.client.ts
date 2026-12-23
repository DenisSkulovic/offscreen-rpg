import { createClient } from 'redis';

// Policy values; the requirements they serve are in REQUIREMENTS.md (CA-7, CA-17, CA-20 to CA-22).
const COMMAND_DEADLINE_MS = 100;
const QUEUE_LIMIT = 256;
const CONNECT_TIMEOUT_MS = 500;
const RECONNECT_BASE_MS = 50;
const RECONNECT_CAP_MS = 2000;
const RECONNECT_JITTER_MS = 200;
const HEARTBEAT_MS = 10_000;
const IDLE_SOCKET_TIMEOUT_MS = 30_000;

/**
 * The command client of one process. It fails fast: no offline queue, a bounded command queue, a
 * deadline on every command (sent or not) and capped, jittered reconnection. `report` runs
 * synchronously on SDK error events, without arguments, so no raw message or credential reaches it;
 * anything it throws is discarded.
 */
export class CommandClient {
  constructor(
    private readonly url: string,
    private readonly report: () => undefined,
  ) {}

  /** A disconnected SDK client: the host connects it, checks `isReady` and destroys it. */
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
        reconnectStrategy: (retries) =>
          Math.min(
            RECONNECT_BASE_MS * 2 ** Math.min(retries, 6),
            RECONNECT_CAP_MS,
          ) + Math.floor(Math.random() * RECONNECT_JITTER_MS),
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
}

/** The official SDK client type, as configured here. Callers use its commands directly. */
export type RedisClient = ReturnType<CommandClient['createDisconnected']>;
