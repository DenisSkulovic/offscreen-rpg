// The default import is the object node's mock timers replace; a named import would keep the real timer.
import timers from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import type { Logger } from '@offscreen/observability';

/**
 * Policy (API-65): how long admitted work may take to drain. The pod was taken out of routing
 * before `SIGTERM` (the workloads' pre-stop delay), and both fit the 30 s termination grace period.
 */
export const DRAIN_DEADLINE_MS = 20_000;

/** Nest's ordered close, bounded by the drain deadline. */
export async function shutDownGracefully(
  app: INestApplication,
  deadlineMs = DRAIN_DEADLINE_MS,
): Promise<'drained' | 'forced'> {
  const deadline = new AbortController();
  try {
    return await Promise.race([
      app.close().then(() => 'drained' as const),
      timers.setTimeout(deadlineMs, 'forced' as const, {
        signal: deadline.signal,
        ref: false,
      }),
    ]);
  } finally {
    deadline.abort();
  }
}

/**
 * SIGTERM or SIGINT starts the drain once; the exit status is zero only for a clean drain. A
 * forced stop is logged, telemetry is flushed, and the process exits nonzero.
 */
export function stopOnSignal(
  app: INestApplication,
  logger: Logger,
  flushTelemetry: () => Promise<void>,
): void {
  const stop = async () => {
    const result = await shutDownGracefully(app).catch(() => 'forced' as const);
    if (result === 'forced') {
      logger.error('api shutdown forced');
      await flushTelemetry().catch(() => undefined);
    }
    exitAfterOutput(result === 'drained' ? 0 : 1);
  };
  const onSignal = () => {
    stop().catch(() => {
      exitAfterOutput(1);
    });
  };
  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);
}

/** Ends the process once what was written to stdout has been handed to the system. */
export function exitAfterOutput(code: number): void {
  process.exitCode = code;
  process.stdout.write('', () => process.exit(code));
}

/**
 * A rejection or exception nothing handled leaves the process in an unknown state: one fixed
 * record, then a nonzero exit for the orchestrator to restart. Nothing from the error is logged.
 */
export function exitOnFatalError(logger: Logger): void {
  const fatal = () => {
    logger.error('api fatal error');
    exitAfterOutput(1);
  };
  process.once('unhandledRejection', fatal);
  process.once('uncaughtException', fatal);
}
