import type { Context } from '@temporalio/activity';

/** The sign of life of one Activity run, which also brings it its cancellation. */
export class ActivityHeartbeat {
  constructor(private readonly context: Pick<Context, 'heartbeat' | 'info'>) {}

  /**
   * Beats while the work runs, six times within the limit that the Workflow set (SP-110, SP-260).
   * Without a limit Temporal reports 0 and wants no sign of life.
   */
  async keepDuring<T>(work: () => Promise<T>): Promise<T> {
    const limitMs = this.context.info.heartbeatTimeoutMs;
    if (limitMs === undefined || limitMs === 0) {
      return work();
    }
    const beat = setInterval(() => {
      this.context.heartbeat();
    }, limitMs / 6);
    try {
      return await work();
    } finally {
      clearInterval(beat);
    }
  }
}
