import { Context } from '@temporalio/activity';
import type { RecoveryService } from '../writing/recovery/recovery.service.js';
import type { RecoveryLimits } from '../writing/recovery/recovery.types.js';
import { ActivityHeartbeat } from './activity-heartbeat.state.js';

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
      await new ActivityHeartbeat(context).keepDuring(() =>
        recovery.recover(limits, context.cancellationSignal),
      );
    },
  };
}
