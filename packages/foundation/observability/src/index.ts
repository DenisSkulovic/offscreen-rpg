import { pino, type DestinationStream, type Logger } from 'pino';

export type { Logger } from 'pino';

/** Largest amount of serialized log data allowed to wait on a blocked stdout. */
const MAX_PENDING_BYTES = 64 * 1024;

export interface LoggerOptions {
  /** Stable service identity, for example `game-api`. */
  readonly serviceName: string;
  /** Pino level; defaults to `info`. */
  readonly level?: string;
}

/**
 * Write-only Pino destination backed by native `process.stdout`. When stdout
 * errors or backs up past the bound, lines are dropped locally instead of
 * growing memory or throwing into business code. No retry, queue or flush.
 */
export function createStdoutDestination(
  stream: NodeJS.WriteStream = process.stdout,
): DestinationStream {
  const state = sinkState(stream);
  return {
    write(line: string): void {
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
    },
  };
}

/** One failed flag and one permanent error listener per stream, however many loggers exist. */
const sinkStates = new WeakMap<NodeJS.WriteStream, { failed: boolean }>();

function sinkState(stream: NodeJS.WriteStream): { failed: boolean } {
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

/**
 * Native Pino logger. Callers pass static messages and small bounded primitive
 * fields; never raw requests, headers, payloads, prompts, SQL or identities.
 */
export function createLogger(
  options: LoggerOptions,
  destination: DestinationStream = createStdoutDestination(),
): Logger {
  return pino(
    {
      level: options.level ?? 'info',
      base: { service: options.serviceName },
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
