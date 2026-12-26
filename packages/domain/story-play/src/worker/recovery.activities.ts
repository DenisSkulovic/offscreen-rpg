import { Context } from '@temporalio/activity';
import type { RecoveryService } from '../writing/recovery/recovery.service.js';
import type { RecoveryLimits } from '../writing/recovery/recovery.types.js';

export interface RecoveryActivities {
  /** One bounded pass (SP-110); the Workflow's timeout ends a pass that stalls (SP-114). */
  recoveryPass(): Promise<void>;
}

export function createRecoveryActivities(
  recovery: Pick<RecoveryService, 'recover'>,
  limits: Partial<RecoveryLimits> = {},
): RecoveryActivities {
  return {
    async recoveryPass() {
      const context = Context.current();
      // Six to the limit that the Workflow set; without a limit, Temporal wants none.
      const { heartbeatTimeoutMs } = context.info;
      const beat =
        heartbeatTimeoutMs === undefined
          ? undefined
          : setInterval(() => {
              context.heartbeat();
            }, heartbeatTimeoutMs / 6);
      try {
        await recovery.recover(limits, context.cancellationSignal);
      } finally {
        clearInterval(beat);
      }
    },
  };
}
