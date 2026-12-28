import { ErrorReply, SocketTimeoutError } from 'redis';

/** What `report` is told of a connection: why an outage began, or that it is over (CA-59, CA-60). */
export type RedisReport =
  'unreachable' | 'rejected' | 'silent' | 'lost' | 'restored';

/** What is read of an SDK client to tell an outage. */
interface Connection {
  readonly isOpen: boolean;
  readonly isReady: boolean;
  readonly on: (event: string, listener: (error: unknown) => void) => unknown;
}

/** Whether one connection is in an outage; the reporter hears of its beginning and its end (CA-9). */
export class ConnectionReport {
  private out = false;
  private wasReady = false;

  constructor(private readonly report: (word: RedisReport) => undefined) {}

  follow(connection: Connection): void {
    connection.on('ready', () => {
      this.restore();
    });
    connection.on('error', (error) => {
      // An error of a ready connection is that of one command, and one its caller ended is no outage.
      if (connection.isOpen && !connection.isReady) {
        this.fail(error);
      }
    });
  }

  /** The connection is not ready: an outage begins, unless one is already running. */
  fail(error: unknown): void {
    if (!this.out) {
      this.out = true;
      this.send(this.toCause(error));
    }
  }

  private restore(): void {
    this.wasReady = true;
    if (this.out) {
      this.out = false;
      this.send('restored');
    }
  }

  private toCause(error: unknown): RedisReport {
    if (error instanceof SocketTimeoutError) {
      return 'silent';
    }
    if (this.wasReady) {
      return 'lost';
    }
    return error instanceof ErrorReply ? 'rejected' : 'unreachable';
  }

  private send(word: RedisReport): void {
    try {
      this.report(word);
    } catch {
      // A failing reporter must never escape into the SDK event loop (CA-28).
    }
  }
}
