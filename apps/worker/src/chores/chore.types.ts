import type { Logger } from '@offscreen/observability';

export type ChoreName = 'reconcile-costs' | 'clear-pictures';

/** A command that has opened what it needs: its one bounded pass, and how that is closed. */
export interface Chore {
  readonly pass: (signal: AbortSignal) => Promise<void>;
  readonly close: () => Promise<void>;
}

/** What is loaded once telemetry has started. */
export interface ChoreWiring {
  readonly createLogger: (level: string) => Pick<Logger, 'warn' | 'error'>;
  readonly open: (
    name: ChoreName,
    env: Record<string, string | undefined>,
    logger: Pick<Logger, 'warn' | 'error'>,
  ) => Promise<Chore>;
}
