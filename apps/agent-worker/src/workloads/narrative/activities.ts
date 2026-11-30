/**
 * Native Activity registration for the story-execution fixture (CONSTRUCTION 3, CONTRACT 3).
 *
 * Node-side only (never imported by the Workflow closure). The NativeOrigin is read from the
 * actual SDK Activity context on every command; no caller data selects or overrides it. Every
 * failure is translated through the shared server classifier to a safe ApplicationFailure of type
 * `D6:<reason>` (nonRetryable unless the classifier marks it retryable), so the Workflow can
 * recognize only the four explicit terminal classes. Cancellation stays cancellation.
 */
import { Context } from '@temporalio/activity';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import type { Database } from '@offscreen/db';
import {
  isNativeRunId,
  type NativeNamespaceId,
} from '@offscreen/story-execution/contracts';
import {
  ACTIVITY_NAMES,
  CustodyRefusal,
  classifyFailure,
  createExecutionCustody,
  type Activities,
  type ActivityName,
  type FixtureAuthorityPort,
  type HostRoute,
  type NativeOrigin,
} from '@offscreen/story-execution/server';
import { FAILURE_TYPE_PREFIX } from './activity-contract.js';

/** Detached exact NativeOrigin from the actual Activity context and the admitted route. */
export function readNativeOrigin(route: HostRoute): NativeOrigin {
  const info = Context.current().info;
  const exec = info.workflowExecution;
  const namespaceId: NativeNamespaceId = route.namespaceId;
  if (
    exec === undefined ||
    typeof exec.workflowId !== 'string' ||
    !isNativeRunId(exec.runId) ||
    typeof info.workflowType !== 'string' ||
    typeof info.namespace !== 'string' ||
    typeof info.activityId !== 'string' ||
    typeof info.activityType !== 'string' ||
    typeof info.isLocal !== 'boolean'
  ) {
    throw new CustodyRefusal('provenance');
  }
  return Object.freeze({
    namespaceId,
    namespaceName: info.namespace,
    workflowId: exec.workflowId,
    runId: exec.runId,
    workflowType: info.workflowType,
    activityId: info.activityId,
    activityType: info.activityType,
    isLocal: info.isLocal,
  });
}

/** Safe failure only: no raw cause, stack-bearing object or private data crosses the boundary. */
export function translateFailure(error: unknown, name: ActivityName): unknown {
  if (error instanceof CancelledFailure) return error;
  const c = classifyFailure(error, name);
  return ApplicationFailure.create({
    message: c.reason,
    type: FAILURE_TYPE_PREFIX + c.reason,
    nonRetryable: !c.retryable,
    details: [],
  });
}

export type NativeActivityDeps = Readonly<{
  database: Database;
  authority: FixtureAuthorityPort;
  route: HostRoute;
}>;

/** Exact remote Activity map: nine members named as registered types (publish included). */
export function createNativeActivities(deps: NativeActivityDeps): Activities {
  const { route } = deps;
  const custody = createExecutionCustody({
    database: deps.database,
    authority: deps.authority,
    route,
    readActivityOrigin: () => readNativeOrigin(route),
  });
  const inner = custody.activities as unknown as Record<
    ActivityName,
    (...args: unknown[]) => Promise<unknown>
  >;
  const wrapped: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  for (const name of ACTIVITY_NAMES) {
    wrapped[name] = async (...args: unknown[]) => {
      try {
        return await inner[name](...args);
      } catch (error) {
        throw translateFailure(error, name);
      }
    };
  }
  return Object.freeze(wrapped) as unknown as Activities;
}
