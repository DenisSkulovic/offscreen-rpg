import type { Logger } from '@offscreen/observability';

/** The process's signals, its fatal errors and its exit (API-60). */
export class ProcessEndClient {
  /**
   * The first SIGTERM or SIGINT starts the stop; one that rejects ends the process nonzero. The
   * listeners stay until the exit, so a signal that follows does not end the process early (API-57).
   */
  onStopSignal(stop: () => Promise<void>): void {
    let stopping = false;
    const onSignal = () => {
      if (stopping) {
        return;
      }
      stopping = true;
      stop().catch(() => {
        this.exitAfterOutput(1);
      });
    };
    process.on('SIGTERM', onSignal);
    process.on('SIGINT', onSignal);
  }

  /**
   * A rejection or exception nothing handled leaves the process in an unknown state: one fixed
   * record, then a nonzero exit for the orchestrator to restart. Nothing from the error is logged.
   */
  exitOnFatalError(logger: Logger): void {
    const fatal = () => {
      logger.error('api fatal error');
      this.exitAfterOutput(1);
    };
    process.once('unhandledRejection', fatal);
    process.once('uncaughtException', fatal);
  }

  /** Ends the process once what was written to stdout has been handed to the system. */
  exitAfterOutput(code: number): void {
    process.exitCode = code;
    process.stdout.write('', () => process.exit(code));
  }
}
