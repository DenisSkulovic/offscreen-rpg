import type { DestinationStream } from 'pino';

/** Largest amount of serialized log data allowed to wait on a blocked stdout. */
const MAX_PENDING_BYTES = 64 * 1024;

/** One failed flag and one permanent error listener per stream, however many loggers exist. */
const sinkStates = new WeakMap<NodeJS.WriteStream, { failed: boolean }>();

/**
 * Write-only Pino destination backed by a native stdout stream. When the stream
 * errors or backs up past the bound, lines are dropped locally instead of
 * growing memory or throwing into business code. No retry, queue or flush.
 */
export class StdoutDestination implements DestinationStream {
  private readonly state: { failed: boolean };

  constructor(private readonly stream: NodeJS.WriteStream) {
    this.state = this.shareSinkState(stream);
  }

  write(line: string): void {
    const { state, stream } = this;
    if (state.failed || stream.writableNeedDrain) {
      return;
    }
    if (stream.writableLength + Buffer.byteLength(line) > MAX_PENDING_BYTES) {
      return;
    }
    try {
      stream.write(line);
    } catch {
      state.failed = true;
    }
  }

  private shareSinkState(stream: NodeJS.WriteStream): { failed: boolean } {
    let state = sinkStates.get(stream);
    if (!state) {
      const created = { failed: false };
      stream.on('error', () => {
        created.failed = true;
      });
      sinkStates.set(stream, created);
      state = created;
    }
    return state;
  }
}
