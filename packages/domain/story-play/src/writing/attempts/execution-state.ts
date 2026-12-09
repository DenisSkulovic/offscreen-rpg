// What an Activity reads about its attempt. `run` is the Run the Activity derived from its own
// `Info`, never caller input.
import { sql } from 'drizzle-orm';
import type { Db } from '@offscreen/db';
import { AuthorityDenied } from '@offscreen/stories';
import type { RunRef } from '@offscreen/usage/composition';
import type { ExecutionMode } from '../../schemas/selection.js';
import { readOperationIdentity } from '../../commands/story-execution-mode.js';
import type { WriterPurpose } from '../policy.js';
import { executorRefOf } from './bind.js';

/** The attempt as stored, for the Run that is calling. */
export async function loadAttemptForRun(
  db: Db,
  run: RunRef,
  attemptId: string,
) {
  const executorRef = executorRefOf(run);
  const { rows } = await db.execute<{
    story_id: string;
    purpose: WriterPurpose;
    executor_ref: string | null;
    usage_operation_id: string | null;
    set_id: string | null;
    base_edition: number | null;
    collection_id: string | null;
    erasure_pending_at: string | null;
    deadline: string | null;
    composition_digest: string | null;
    configuration_revision: number;
  }>(sql`
    select m.story_id, m.purpose, m.composition_digest, m.configuration_revision,
           a.executor_ref, a.usage_operation_id,
           a.erasure_pending_at, a.deadline,
           w.id as set_id, w.base_edition, w.collection_id
    from story_play_attempt a
    join story_play_admission m on m.id = a.admission_id
    left join working_set w on w.attempt_id = a.id
    where a.id = ${attemptId}`);
  const row = rows[0];
  if (row === undefined) {
    throw new AuthorityDenied();
  }
  return { ...row, run, executorRef, bound: row.executor_ref };
}

export async function requireOwnedAttempt(
  db: Db,
  run: RunRef,
  attemptId: string,
) {
  const found = await loadAttemptForRun(db, run, attemptId);
  const operationId = found.usage_operation_id;
  if (found.bound !== found.executorRef || operationId === null) {
    throw new AuthorityDenied();
  }
  const operation = await readOperationIdentity(db, operationId);
  if (!operation) {
    throw new AuthorityDenied();
  }
  return {
    ...found,
    storyId: found.story_id,
    operationId,
    userId: operation.actorId,
    transport: operation.transport as ExecutionMode,
    routeId: operation.routeId,
    routeVersion: operation.routeVersion,
    priceDigest: operation.priceDigest,
  };
}
