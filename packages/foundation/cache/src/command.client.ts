import {
  createClient,
  SocketTimeoutError,
  TimeoutError,
  TimeoutReadError,
} from 'redis';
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
  readonly withCommandOptions: (options: {
    readonly timeout: number;
    readonly rejectInFlight: boolean;
  }) => { readonly ping: () => Promise<unknown> };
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
   * The SDK's socket timeout starts anew with every write, so commands that get no answer keep a
   * silent connection alive. A ping of our own, one at a time, may wait the whole idle limit for its
   * answer (CA-47); the SDK's ping has the deadline of a command, which a slow Redis misses.
   */
  private endWhenSilent(client: Droppable, report: ConnectionReport): void {
    let beat: NodeJS.Timeout | undefined;
    const stop = (): void => {
      clearTimeout(beat);
    };
    const next = (): void => {
      stop();
      beat = setTimeout(() => {
        this.ping(client).then(goOn, (error: unknown) => {
          if (
            error instanceof TimeoutError ||
            error instanceof TimeoutReadError
          ) {
            this.drop(client, report, stop);
          } else {
            // Redis answered with a refusal, or the client had no room: not silence.
            goOn();
          }
        });
      }, this.limits.heartbeatMs).unref();
    };
    // A ping that the loss of its connection rejected is not followed by another.
    const goOn = (): void => {
      if (client.isReady) {
        next();
      }
    };
    client.on('ready', next);
    client.on('reconnecting', stop);
    client.on('end', stop);
  }

  private async ping(client: Droppable): Promise<unknown> {
    const patient = { timeout: this.limits.idleMs, rejectInFlight: true };
    return await client.withCommandOptions(patient).ping();
  }

  private drop(
    client: Droppable,
    report: ConnectionReport,
    stop: () => void,
  ): void {
    if (!client.isReady) {
      return;
    }
    client.destroy();
    // Rejects only when the caller ends the client (CA-48): no ping of it follows.
    client.connect().catch(stop);
    // Last, so that a reporter which ends the client is not overruled.
    report.fail(new SocketTimeoutError(this.limits.idleMs));
  }

  private toReconnectDelay(retries: number): number {
    const grown = RECONNECT_BASE_MS * 2 ** Math.min(retries, 6);
    const jitter = Math.floor(Math.random() * RECONNECT_JITTER_MS);
    return Math.min(grown, RECONNECT_CAP_MS) + jitter;
  }
}
