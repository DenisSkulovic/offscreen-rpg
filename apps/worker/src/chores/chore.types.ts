import type { Logger } from '@offscreen/observability';

export type ChoreName = 'reconcile-costs' | 'clear-pictures' | 'erase-accounts';

type ChoreLogger = Pick<Logger, 'info' | 'warn' | 'error'>;

/** What a pass says of itself: numbers alone, and whether its work has fallen behind. */
export interface ChoreReport {
  readonly counts: Readonly<Record<string, number>>;
  readonly late: boolean;
}

/** A command that has opened what it needs: its one bounded pass, which may answer with a report, and how that is closed. */
export interface Chore {
  readonly pass: (signal: AbortSignal) => Promise<ChoreReport | undefined>;
  readonly close: () => Promise<void>;
}

/** What is loaded once telemetry has started. */
export interface ChoreWiring {
  readonly createLogger: (level: string) => ChoreLogger;
  readonly open: (
    name: ChoreName,
    env: Record<string, string | undefined>,
    logger: ChoreLogger,
  ) => Promise<Chore>;
}
