import { isGrpcServiceError } from '@temporalio/client';
import { WorkflowNotFoundError } from '@temporalio/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import { CONTENT_SCOPE_LOCK_CLASS } from '../../content/locks.js';
import { closeUnboundAttempt } from '../../writing/attempts/close.js';
import { attemptWorkflowId, type TemporalClient } from '../start.js';

/*
 * Temporal history of erased content (shared contracts §3.3, DUR §9). `erasure_pending_at`
 * is the durable intent and also forbids new work for the attempt, so it is cleared only
 * once the attempt is no longer `running` and no execution of it is left. An open attempt
 * is cancelled, never terminated.
 */

const grpcStatusCode = (error: unknown): string | undefined =>
  isGrpcServiceError(error) ? String(error.code) : undefined;

export interface ErasurePending {
  readonly id: string;
  readonly status: string;
  /** No Run ever bound the attempt (`executor_ref` is null). */
  readonly unbound: boolean;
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
  client: TemporalClient,
  executorRef: string,
): Promise<'open' | 'closed' | 'absent'> {
  const [namespace, workflowId, runId] = z
    .array(z.string())
    .catch([])
    .parse(JSON.parse(executorRef));
  if (namespace !== client.options.namespace || !workflowId || !runId) {
    throw new Error('story play executor is not of this namespace');
  }
  try {
    const { status } = await client.workflow
      .getHandle(workflowId, runId)
      .describe();
    return CLOSED_STATUSES.has(status.name) ? 'closed' : 'open';
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) {
      return 'absent';
    }
    throw error;
  }
}

export type ExecutionStep =
  /** The history is gone and the marker is cleared. */
  | 'deleted'
  | 'cancel_requested'
  /** An unbound attempt was ended; a later step deletes its history. */
  | 'attempt_closed'
  | 'waiting';

async function executionState(
  client: TemporalClient,
  workflowId: string,
): Promise<'open' | 'closed' | 'absent'> {
  try {
    const { status } = await client.workflow.getHandle(workflowId).describe();
    return CLOSED_STATUSES.has(status.name) ? 'closed' : 'open';
  } catch (error) {
    if (error instanceof WorkflowNotFoundError) {
      return 'absent';
    }
    throw error;
  }
}

async function deleteExecution(
  client: TemporalClient,
  workflowId: string,
): Promise<void> {
  try {
    await client.workflowService.deleteWorkflowExecution({
      namespace: client.options.namespace,
      workflowExecution: { workflowId },
    });
  } catch (error) {
    if (grpcStatusCode(error) !== '5') {
      throw error;
    }
  }
}

export interface AdvanceErasureDeps {
  /** Replaced only by unit tests. */
  readonly closeUnboundAttempt?: typeof closeUnboundAttempt | undefined;
}

/** One step for one marked attempt. Repeating it is safe. */
export async function advanceErasure(
  client: TemporalClient,
  db: Db,
  attempt: ErasurePending,
  deps: AdvanceErasureDeps = {},
): Promise<ExecutionStep> {
  const workflowId = attemptWorkflowId(attempt.id);
  // Asked even for a `held` attempt: only the server knows its Workflow is over.
  const state = await executionState(client, workflowId);
  if (state === 'open') {
    // A sealed or terminal attempt is finishing; cancelling could lose its publication.
    if (attempt.status !== 'running') {
      return 'waiting';
    }
    try {
      await client.workflow.getHandle(workflowId).cancel();
    } catch (error) {
      if (!(error instanceof WorkflowNotFoundError)) {
        throw error;
      }
    }
    return 'cancel_requested';
  }
  if (attempt.status === 'running') {
    // A bound attempt is closed by the reconciler's ended-Run class, which needs the
    // history. A missing unbound one is still started, and its bind is refused.
    if (!attempt.unbound || state !== 'closed') {
      return 'waiting';
    }
    const result = await (deps.closeUnboundAttempt ?? closeUnboundAttempt)(db, {
      attemptId: attempt.id,
      outcome: { failureCode: 'content-erased' },
    });
    return result.status === 'committed' &&
      (result.value.kind === 'failed_known' || result.value.kind === 'held')
      ? 'attempt_closed'
      : 'waiting';
  }
  if (state === 'closed') {
    await deleteExecution(client, workflowId);
  }
  await db.execute(sql`
    update story_play_attempt set erasure_pending_at = null
    where id = ${attempt.id} and erasure_pending_at = ${attempt.marked}::timestamptz
      and status <> 'running'`);
  return 'deleted';
}

interface DeletedExecutions {
  readonly deleted: number;
  /** Still marked: open, still running, or a failed call. The reconciler finishes them. */
  readonly pending: number;
}

/**
 * Marks every funded attempt of the story, under the same exclusive content scope lock and
 * attempt row order as `eraseContent`, so that no result is read back or stored meanwhile.
 */
async function markStoryAttempts(db: Db, storyId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${CONTENT_SCOPE_LOCK_CLASS}::int4, hashtext(${storyId}::text))`,
    );
    const { rows } = await tx.execute<{ id: string }>(sql`
      select a.id from story_play_attempt a
      join story_play_admission m on m.id = a.admission_id
      where m.story_id = ${storyId} and a.usage_operation_id is not null
      order by a.id for no key update of a`);
    if (rows.length === 0) {
      return;
    }
    await tx.execute(sql`
      update story_play_attempt set erasure_pending_at = now()
      where id = any(${sql.param(rows.map((row) => row.id))}::uuid[])`);
  });
}

/**
 * Story erasure: marks every funded attempt of the story, then deletes the executions that
 * are already over and asks the running ones to cancel.
 */
export async function deleteStoryExecutions(
  client: TemporalClient,
  db: Db,
  storyId: string,
): Promise<DeletedExecutions> {
  await markStoryAttempts(db, storyId);
  const { rows } = await db.execute<{
    id: string;
    status: string;
    unbound: boolean;
    marked: string;
  }>(sql`
    select a.id, a.status, a.executor_ref is null as unbound,
           a.erasure_pending_at::text as marked
    from story_play_attempt a
    join story_play_admission m on m.id = a.admission_id
    where m.story_id = ${storyId} and a.erasure_pending_at is not null
    order by a.id`);
  let deleted = 0;
  for (const attempt of rows) {
    try {
      if ((await advanceErasure(client, db, attempt)) === 'deleted') {
        deleted += 1;
      }
    } catch {
      // The marker stays.
    }
  }
  return { deleted, pending: rows.length - deleted };
}
