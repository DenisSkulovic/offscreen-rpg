import type { ActivityInterceptorsFactory } from '@temporalio/worker';

type Activity = Parameters<ActivityInterceptorsFactory>[0];

/** The heartbeats of one Activity attempt, which also bring it its cancellation. */
export class ActivityHeartbeat {
  constructor(
    private readonly activity: Pick<Activity, 'heartbeat' | 'info'>,
  ) {}

  /**
   * Heartbeats while the work runs, six times within the limit that the Workflow set (WRK-87).
   * Without a limit Temporal reports 0 and wants none (WRK-88).
   */
  async keepDuring<T>(work: () => Promise<T>): Promise<T> {
    const limitMs = this.activity.info.heartbeatTimeoutMs;
    if (limitMs === undefined || limitMs === 0) {
      return work();
    }
    const beat = setInterval(() => {
      this.activity.heartbeat();
    }, limitMs / 6);
    try {
      return await work();
    } finally {
      clearInterval(beat);
    }
  }
}
