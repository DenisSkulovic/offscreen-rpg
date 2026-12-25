import type { DestinationStream } from 'pino';

/** Largest amount of serialized log data allowed to wait on a blocked stdout. */
const MAX_PENDING_BYTES = 64 * 1024;

/** One permanent error listener and one failure mark per stream, however many loggers exist. */
const watchedStreams = new WeakSet<NodeJS.WriteStream>();
const failedStreams = new WeakSet<NodeJS.WriteStream>();

/**
 * Write-only Pino destination backed by a native stdout stream. When the stream
 * errors or backs up past the bound, lines are dropped locally instead of
 * growing memory or throwing into business code. No retry, queue or flush.
 */
export class StdoutDestination implements DestinationStream {
  constructor(private readonly stream: NodeJS.WriteStream) {
    this.watchErrors(stream);
  }

  write(line: string): void {
    const { stream } = this;
    if (failedStreams.has(stream) || stream.writableNeedDrain) {
      return;
    }
    if (stream.writableLength + Buffer.byteLength(line) > MAX_PENDING_BYTES) {
      return;
    }
    try {
      stream.write(line);
    } catch {
      failedStreams.add(stream);
    }
  }

  private watchErrors(stream: NodeJS.WriteStream): void {
    if (!watchedStreams.has(stream)) {
      watchedStreams.add(stream);
      stream.on('error', () => {
        failedStreams.add(stream);
      });
    }
  }
}
