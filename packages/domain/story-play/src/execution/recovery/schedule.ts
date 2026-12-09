import {
  ScheduleAlreadyRunning,
  type Client,
  type ScheduleDescription,
} from '@temporalio/client';

export const RECONCILE_SCHEDULE_ID = 'story-play-reconcile';
export const RECONCILE_WORKFLOW_TYPE = 'reconcileWorkflow';
const EVERY_MS = 60_000;

const reconcileSchedule = (taskQueue: string) => ({
  spec: { intervals: [{ every: EVERY_MS }] },
  action: {
    type: 'startWorkflow' as const,
    workflowType: RECONCILE_WORKFLOW_TYPE,
    workflowId: RECONCILE_SCHEDULE_ID,
    taskQueue,
    args: [] as [],
  },
});

/** Whether the described schedule already is the wanted one. Pause state is the operator's. */
export function isCurrentSchedule(
  found: Pick<ScheduleDescription, 'spec' | 'action' | 'policies'>,
  taskQueue: string,
): boolean {
  const intervals = found.spec.intervals ?? [];
  return (
    intervals.length === 1 &&
    intervals[0]!.every === EVERY_MS &&
    (intervals[0]!.offset ?? 0) === 0 &&
    (found.spec.calendars ?? []).length === 0 &&
    found.action.workflowType === RECONCILE_WORKFLOW_TYPE &&
    found.action.taskQueue === taskQueue &&
    found.policies.overlap === 'SKIP'
  );
}

/** Creates the 60 s schedule, or updates one that differs. Safe from every worker at start. */
export async function ensureReconcileSchedule(
  client: Client,
  taskQueue: string,
): Promise<'created' | 'updated' | 'unchanged'> {
  const wanted = reconcileSchedule(taskQueue);
  try {
    await client.schedule.create({
      scheduleId: RECONCILE_SCHEDULE_ID,
      ...wanted,
      policies: { overlap: 'SKIP' },
    });
    return 'created';
  } catch (error) {
    if (!(error instanceof ScheduleAlreadyRunning)) {
      throw error;
    }
  }
  const handle = client.schedule.getHandle(RECONCILE_SCHEDULE_ID);
  if (isCurrentSchedule(await handle.describe(), taskQueue)) {
    return 'unchanged';
  }
  await handle.update((previous) => ({
    ...previous,
    ...wanted,
    policies: { ...previous.policies, overlap: 'SKIP' },
  }));
  return 'updated';
}
