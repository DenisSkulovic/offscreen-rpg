import {
  ScheduleAlreadyRunning,
  type ScheduleDescription,
  type ScheduleUpdateOptions,
} from '@temporalio/client';
import type { Duration } from '@temporalio/common';

export const RECONCILE_SCHEDULE_ID = 'story-play-reconcile';
export const RECONCILE_WORKFLOW_TYPE = 'reconcileWorkflow';
const EVERY_MS = 60_000;
// A pass that cannot finish, as when its Workflow task keeps failing, ends so the next can start.
const RUN_TIMEOUT_MS = 10 * 60_000;

const reconcileSchedule = (taskQueue: string) => ({
  spec: { intervals: [{ every: EVERY_MS }] },
  action: {
    type: 'startWorkflow' as const,
    workflowType: RECONCILE_WORKFLOW_TYPE,
    workflowId: RECONCILE_SCHEDULE_ID,
    taskQueue,
    workflowRunTimeout: RUN_TIMEOUT_MS,
    args: [] as [],
  },
});

/** The part of a described schedule this code reads; the SDK's description satisfies it. */
export interface ScheduleSnapshot {
  readonly spec: ScheduleDescription['spec'];
  readonly action: {
    readonly workflowType: string;
    readonly taskQueue: string;
    readonly workflowRunTimeout?: Duration | undefined;
  };
  readonly policies: { readonly overlap?: string | undefined };
  readonly state: { readonly paused: boolean };
}

/** Whether the described schedule already is the wanted one. Pause state is the operator's. */
export function isCurrentSchedule(
  found: Omit<ScheduleSnapshot, 'state'>,
  taskQueue: string,
): boolean {
  return (
    isEveryMinute(found.spec) &&
    found.action.workflowType === RECONCILE_WORKFLOW_TYPE &&
    found.action.taskQueue === taskQueue &&
    found.action.workflowRunTimeout === RUN_TIMEOUT_MS &&
    found.policies.overlap === 'SKIP'
  );
}

/** One 60 s interval with no offset, and no calendar. */
function isEveryMinute(spec: ScheduleDescription['spec']): boolean {
  const intervals = spec.intervals ?? [];
  const first = intervals[0];
  if (first === undefined) {
    return false;
  }
  const offset = first.offset;
  return (
    intervals.length === 1 &&
    first.every === EVERY_MS &&
    // The server may leave a zero phase unset.
    offset === 0 &&
    (spec.calendars ?? []).length === 0
  );
}

/** What the schedule code uses of the Temporal Client; the real `Client` satisfies it. */
export interface ScheduleClient {
  readonly schedule: {
    create(
      options: {
        readonly scheduleId: string;
        readonly policies: { readonly overlap: 'SKIP' };
      } & ReturnType<typeof reconcileSchedule>,
    ): Promise<unknown>;
    getHandle(scheduleId: string): {
      describe(): Promise<ScheduleSnapshot>;
      update(
        change: (previous: ScheduleSnapshot) => ScheduleUpdateOptions,
      ): Promise<unknown>;
    };
  };
}

/** Creates the 60 s schedule, or updates one that differs. Safe from every worker at start. */
export async function ensureReconcileSchedule(
  client: ScheduleClient,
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
