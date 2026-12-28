// The package's lines in the application's logger (MEX-208): fixed messages, their values in fields,
// never an input, output or error's text. A line that cannot be written is lost (MEX-209).
// The development Collector drops a message it does not list: add or reword one here, or in the
// reconciliation service, also in infra/platform/observability/dev/collector.yaml and in
// infra/development/tests/dev-group-producer.ts.
import type { Logger } from '@offscreen/observability';

/** One call, as a line names it. */
interface CallPlace {
  readonly operationId: string;
  readonly ordinal: number;
}

/** Every line this package writes to the application's logger. */
export class CallLogClient {
  constructor(private readonly logger: Pick<Logger, 'warn' | 'error'>) {}

  /** MEX-206: the message says which of the two it was. */
  inputRefused({ operationId, ordinal }: CallPlace, message: string): void {
    this.write('error', { operationId, ordinal }, message);
  }

  /** MEX-191. */
  severalProviderIds(
    { operationId, ordinal }: CallPlace,
    attemptId: string,
    effectIds: readonly string[],
  ): void {
    this.write(
      'warn',
      { operationId, ordinal, attemptId, effectIds },
      'model call reply named several provider ids',
    );
  }

  /** MEX-108. */
  earlyIdNotRecorded(attemptId: string): void {
    this.write(
      'error',
      { attemptId },
      'model call early provider id not recorded',
    );
  }

  /** MEX-169. */
  settlementWarned(
    attemptId: string,
    outcome: { readonly costUsd: string; readonly effectId: string | null },
    warnings: readonly string[],
  ): void {
    const { costUsd, effectId } = outcome;
    this.write(
      'warn',
      { attemptId, warnings, costUsd, effectId },
      'usage warned of a model call settlement',
    );
  }

  /** MEX-100. */
  routeNotAllocated({
    operationId,
    ordinal,
    route: { source, provider, item },
  }: CallPlace & {
    readonly route: {
      readonly source: string;
      readonly provider: string;
      readonly item: string;
    };
  }): void {
    this.write(
      'error',
      { operationId, ordinal, source, provider, item },
      'model call route is not an allocation of its operation',
    );
  }

  /** MEX-128: the message says what was wrong with a correction. */
  correction(attemptId: string, message: string): void {
    this.write('warn', { attemptId }, message);
  }

  private write(
    level: 'warn' | 'error',
    fields: object,
    message: string,
  ): void {
    try {
      this.logger[level](fields, message);
    } catch {
      // Nobody left to tell: the logger is what failed.
    }
  }
}
