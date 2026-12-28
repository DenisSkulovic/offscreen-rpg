import { pino } from 'pino';
import type { DestinationStream, Logger } from 'pino';
import { toWritableArguments, toWritableFields } from './record.rules.js';
import { StdoutDestination } from './stdout-destination.client.js';

export interface LoggerOptions {
  /** Stable service identity, for example `example-api`. */
  readonly serviceName: string;
  /** Pino level; defaults to `info`. */
  readonly level?: string;
}

/**
 * Pino's OpenTelemetry instrumentation takes the field under this name out of the record and reads
 * it as an exception, which drops the class of an error that has a code. No record uses the name,
 * so an error stays an ordinary field, `err`, in the output and in the export.
 */
const NO_EXCEPTION_KEY = '[exception]';

/** A destination over native `process.stdout` that drops lines instead of waiting. */
export function createStdoutDestination(
  stream: NodeJS.WriteStream = process.stdout,
): DestinationStream {
  return new StdoutDestination(stream);
}

/**
 * Native Pino logger. Callers pass static messages and small bounded primitive
 * fields; never raw requests, headers, payloads, prompts, SQL or identities.
 * Pino runs `logMethod` only for a line at or above the level.
 */
export function createLogger(
  options: LoggerOptions,
  destination: DestinationStream = createStdoutDestination(),
): Logger {
  const logger = pino(
    {
      level: options.level ?? 'info',
      base: { service: options.serviceName },
      errorKey: NO_EXCEPTION_KEY,
      formatters: { level: (label) => ({ level: label }) },
      hooks: {
        logMethod(args, method) {
          try {
            Reflect.apply(method, this, toWritableArguments(args));
          } catch {
            // What can still throw is not of the arguments, such as a child's serializer.
            writeFailure(this, method);
          }
        },
      },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
  guardChildFields(logger);
  return logger;
}

function writeFailure(logger: Logger, method: (message: string) => void): void {
  try {
    method.call(logger, 'log record could not be written');
  } catch {
    // Nobody left to tell: the logger itself failed (OBS-56).
  }
}

/** Pino writes a child's fields without the hook. Every child inherits these two. */
function guardChildFields(logger: Logger): void {
  for (const name of ['child', 'setBindings']) {
    const native: unknown = Reflect.get(logger, name);
    if (typeof native === 'function') {
      Reflect.set(
        logger,
        name,
        function (this: Logger, fields: unknown, ...rest: unknown[]): unknown {
          const made: unknown = Reflect.apply(native, this, [
            // Pino refuses a child without fields in its own words.
            typeof fields === 'object' && fields !== null
              ? toWritableFields(fields)
              : fields,
            ...rest,
          ]);
          return made;
        },
      );
    }
  }
}
