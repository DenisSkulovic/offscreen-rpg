import { isGrpcServiceError, type Client } from '@temporalio/client';
import { WorkflowNotFoundError } from '@temporalio/common';
import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/document-collections';
import { attemptWorkflowId } from '../execution/start.js';

/*
 * Temporal history of erased content (shared contracts §3.3, DUR §9). `erasure_pending_at`
 * is the durable intent; it is cleared once no execution of the attempt is left. An open
 * attempt is cancelled, never terminated.
 */

const GRPC_NOT_FOUND = 5;

export interface ErasurePending {
  readonly id: string;
  readonly status: string;
  /** The marker as read, so that a later erasure is not cleared with it. */
  readonly marked: string;
}

const CLOSED_STATUSES: ReadonlySet<string> = new Set([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TERMINATED',
  'TIMED_OUT',
]);

/**
 * The exact Run an attempt is bound to. `closed` and `absent` are the server's own answers;
 * any other status reads `open`, and a failed or foreign-namespace lookup throws.
 */
export async function recordedExecutionState(
  client: Client,
  executorRef: string,
): Promise<'open' | 'closed' | 'absent'> {
  const [namespace, workflowId, runId] = JSON.parse(executorRef) as string[];
  if (namespace !== client.options.namespace || !workflowId || !runId)
    throw new Error('story play executor is not of this namespace');
  try {
    const { status } = await client.workflow
      .getHandle(workflowId, runId)
      .describe();
    return CLOSED_STATUSES.has(status.name) ? 'closed' : 'open';
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) return 'absent';
    throw error;
  }
}

export type ExecutionStep = 'deleted' | 'cancel_requested' | 'waiting';

async function executionState(
  client: Client,
  workflowId: string,
): Promise<'open' | 'closed' | 'absent'> {
  try {
    const { status } = await client.workflow.getHandle(workflowId).describe();
    return status.name === 'RUNNING' ? 'open' : 'closed';
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) return 'absent';
    throw error;
  }
}

async function deleteExecution(
  client: Client,
  workflowId: string,
): Promise<void> {
  try {
    await client.workflowService.deleteWorkflowExecution({
      namespace: client.options.namespace,
      workflowExecution: { workflowId },
    });
  } catch (error) {
    if (!isGrpcServiceError(error) || error.code !== GRPC_NOT_FOUND)
      throw error;
  }
}

/** One step for one marked attempt. Repeating it is safe. */
export async function advanceErasure(
  client: Client,
  db: Db,
  attempt: ErasurePending,
): Promise<ExecutionStep> {
  const workflowId = attemptWorkflowId(attempt.id);
  // A held attempt's Workflow is over; whatever its money still owes is in Usage.
  const state =
    attempt.status === 'held'
      ? 'closed'
      : await executionState(client, workflowId);
  if (state === 'open') {
    // A sealed or terminal attempt is finishing; cancelling could lose its publication.
    if (attempt.status !== 'running') return 'waiting';
    try {
      await client.workflow.getHandle(workflowId).cancel();
    } catch (error) {
      if (!(error instanceof WorkflowNotFoundError)) throw error;
    }
    return 'cancel_requested';
  }
  if (state === 'closed') await deleteExecution(client, workflowId);
  await db.execute(sql`
    update story_play_attempt set erasure_pending_at = null
    where id = ${attempt.id} and erasure_pending_at = ${attempt.marked}::timestamptz`);
  return 'deleted';
}

export interface DeletedExecutions {
  readonly deleted: number;
  /** Still marked: open, or a failed call. The reconciler finishes them. */
  readonly pending: number;
}

/**
 * Story erasure: marks every funded attempt of the story, then deletes the executions that
 * are already closed and asks the running ones to cancel.
 */
export async function deleteStoryExecutions(
  client: Client,
  db: Db,
  storyId: string,
): Promise<DeletedExecutions> {
  await db.execute(sql`
    update story_play_attempt a set erasure_pending_at = now()
    from story_play_admission m
    where m.id = a.admission_id and m.story_id = ${storyId}
      and a.usage_operation_id is not null`);
  const { rows } = await db.execute<{
    id: string;
    status: string;
    marked: string;
  }>(sql`
    select a.id, a.status, a.erasure_pending_at::text as marked
    from story_play_attempt a
    join story_play_admission m on m.id = a.admission_id
    where m.story_id = ${storyId} and a.erasure_pending_at is not null
    order by a.id`);
  let deleted = 0;
  for (const attempt of rows) {
    try {
      if ((await advanceErasure(client, db, attempt)) === 'deleted')
        deleted += 1;
    } catch {
      // The marker stays.
    }
  }
  return { deleted, pending: rows.length - deleted };
}
