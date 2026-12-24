// Bundled into the Workflow sandbox by `startTemporal({ losesWorkers: true })`: imports types only.
import type { WorkflowInterceptorsFactory } from '@temporalio/workflow';

/**
 * A lost Worker is noticed when its heartbeats stop, after 30 s in production, and its attempt is
 * tried again 5 s later. Here both waits are short. A limit the Workflow does not set stays unset.
 */
export const interceptors: WorkflowInterceptorsFactory = () => ({
  outbound: [
    {
      scheduleActivity(input, next) {
        const { heartbeatTimeout, retry } = input.options;
        return next({
          ...input,
          options: {
            ...input.options,
            ...(heartbeatTimeout !== undefined && { heartbeatTimeout: '2s' }),
            ...(retry && { retry: { ...retry, initialInterval: '100ms' } }),
          },
        });
      },
    },
  ],
});
