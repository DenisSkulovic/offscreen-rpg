// The heartbeats that the release's Worker gives every Activity (WRK-87, WRK-88 of `apps/worker`),
// which no package may import, for the Workers of the durable harness.
import type { ActivityInterceptorsFactory } from '@temporalio/worker';

export const signOfLife: ActivityInterceptorsFactory = (context) => ({
  inbound: {
    async execute(input, next) {
      const limitMs = context.info.heartbeatTimeoutMs;
      if (limitMs === undefined || limitMs === 0) {
        return next(input);
      }
      const beat = setInterval(() => {
        context.heartbeat();
      }, limitMs / 6);
      try {
        return await next(input);
      } finally {
        clearInterval(beat);
      }
    },
  },
});
