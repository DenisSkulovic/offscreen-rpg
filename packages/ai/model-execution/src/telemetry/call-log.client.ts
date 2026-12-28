// Declared so that the specification compiles; nothing is built yet.
import type { Logger } from '@offscreen/observability';

/** One call, as a line names it. */
interface CallPlace {
  readonly operationId: string;
  readonly ordinal: number;
}

/** Every line this package writes to the application's logger. */
export class CallLogClient {
  constructor(readonly logger: Pick<Logger, 'warn' | 'error'>) {}

  inputRefused(_call: CallPlace, _message: string): void {
    throw new Error('not built');
  }

  severalProviderIds(
    _call: CallPlace,
    _attemptId: string,
    _effectIds: readonly string[],
  ): void {
    throw new Error('not built');
  }

  earlyIdNotRecorded(_attemptId: string): void {
    throw new Error('not built');
  }

  settlementWarned(
    _attemptId: string,
    _outcome: { readonly costUsd: string; readonly effectId: string | null },
    _warnings: readonly string[],
  ): void {
    throw new Error('not built');
  }

  routeNotAllocated(
    _call: CallPlace & {
      readonly route: {
        readonly source: string;
        readonly provider: string;
        readonly item: string;
      };
    },
  ): void {
    throw new Error('not built');
  }

  correction(_attemptId: string, _message: string): void {
    throw new Error('not built');
  }
}
