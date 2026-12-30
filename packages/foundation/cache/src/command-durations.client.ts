import { tracingChannel } from 'node:diagnostics_channel';
import { metrics } from '@opentelemetry/api';
import { CHANNELS, ErrorReply, TimeoutError, TimeoutReadError } from 'redis';

/** What is read of the SDK's announcement: one object per command, filled in as it ends. */
interface Announcement {
  /** A single command's name; a batch has none. */
  readonly command?: string;
  readonly batchMode?: 'MULTI' | 'PIPELINE';
  readonly error?: unknown;
}

/** In seconds: from a Redis nearby to well past the command deadline. */
const DURATION_BOUNDARIES = [
  0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1,
];

/**
 * The durations of the commands of every SDK client in the process, as the SDK announces them on its
 * diagnostics channels (CA-61 to CA-63). It announces no subscribing, no
 * handshake and no transaction that it refuses to send. Nothing of a command but its name is read.
 */
export class CommandDurations {
  private readonly durations = metrics
    .getMeter('offscreen.cache')
    .createHistogram('offscreen.redis.command.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: DURATION_BOUNDARIES },
    });
  private readonly startedAt = new WeakMap<object, number>();

  /** Starts recording; the answer ends it. */
  watch(): () => void {
    // A command of a pipeline is announced by itself, so only a transaction counts as a batch.
    const stopCommands = this.follow(CHANNELS.TRACE_COMMAND, (announced) =>
      announced.command?.toLowerCase(),
    );
    const stopBatches = this.follow(CHANNELS.TRACE_BATCH, (announced) =>
      announced.batchMode === 'MULTI' ? 'multi' : undefined,
    );
    return () => {
      stopCommands();
      stopBatches();
    };
  }

  private follow(
    name: string,
    readCommand: (announced: Announcement) => string | undefined,
  ): () => void {
    const channel = tracingChannel<unknown, Announcement>(name);
    // Node rethrows what a subscriber throws as an uncaught exception: nothing here may throw.
    // Node asks for all five; an error is read off the announcement when the command ends.
    const unread = (): void => undefined;
    const subscribers = {
      end: unread,
      asyncStart: unread,
      error: unread,
      start: (announced: Announcement) => {
        this.startedAt.set(announced, performance.now());
      },
      asyncEnd: (announced: Announcement) => {
        this.record(announced, readCommand(announced));
      },
    };
    channel.subscribe(subscribers);
    return () => {
      channel.unsubscribe(subscribers);
    };
  }

  private record(announced: Announcement, command: string | undefined): void {
    const startedAt = this.startedAt.get(announced);
    if (command === undefined || startedAt === undefined) {
      return;
    }
    this.durations.record((performance.now() - startedAt) / 1000, {
      'offscreen.redis.command': command,
      'offscreen.redis.outcome': this.toOutcome(announced),
    });
  }

  private toOutcome(announced: Announcement): string {
    if (!('error' in announced)) {
      return 'completed';
    }
    const { error } = announced;
    if (error instanceof TimeoutError || error instanceof TimeoutReadError) {
      return 'timeout';
    }
    return error instanceof ErrorReply ? 'refused' : 'unavailable';
  }
}
