import { pino } from 'pino';
import type { DestinationStream, Logger } from 'pino';
import { StdoutDestination } from './stdout-destination.client.js';

export interface LoggerOptions {
  /** Stable service identity, for example `example-api`. */
  readonly serviceName: string;
  /** Pino level; defaults to `info`. */
  readonly level?: string;
}

/** A destination over native `process.stdout` that drops lines instead of waiting. */
export function createStdoutDestination(
  stream: NodeJS.WriteStream = process.stdout,
): DestinationStream {
  return new StdoutDestination(stream);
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
