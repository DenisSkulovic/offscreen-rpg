import { sql } from 'drizzle-orm';
import { readCaptureForAdmission } from '@offscreen/stories';
import {
  bindExecution,
  financeTransaction,
  readOperation,
  type FinanceResult,
} from '@offscreen/usage/composition';
import type { Db, Tx } from '@offscreen/db';
import { readStoryExecutionMode } from '../../commands/story-execution-mode.js';
import {
  requirePolicyForMode,
  type StoryPlayAuthorityByTransport,
} from '../../execution/story-authority.js';
import {
  admittedCompositionHolds,
  type CompositionCapture,
} from '../composition-digest.js';
import { WRITER_PURPOSES, type WriterPurpose } from '../policy.js';

/** The Temporal Workflow Run that owns an attempt. */
export interface RunRef {
  readonly namespace: string;
  readonly workflowId: string;
  readonly runId: string;
}

/** The `executor_ref` of an attempt, and its Usage execution: the exact Run, unambiguously encoded. */
export const executorRefOf = (run: RunRef): string =>
  JSON.stringify([run.namespace, run.workflowId, run.runId]);

export interface BindAttemptDeps {
  readonly authority: StoryPlayAuthorityByTransport;
  /** Replaced only by unit tests. */
  readonly readCapture?: (
    tx: Tx,
    storyId: string,
    revision: number,
  ) => Promise<CompositionCapture>;
  readonly bindExecution?: typeof bindExecution;
}

export type BoundAttempt =
  | {
      readonly kind: 'bound';
      readonly storyId: string;
      /** The actor of the attempt's Usage operation. */
      readonly userId: string;
      readonly purpose: WriterPurpose;
      readonly executorRef: string;
      readonly admissionId: string;
      readonly openingPolicy: 'continue' | 'hold' | null;
      /** The operation's expiry, written as the attempt deadline. */
      readonly deadline: string;
    }
  /** Nothing was written. */
  | { readonly kind: 'refused'; readonly reason: string };

const refused = (reason: string): BoundAttempt => ({ kind: 'refused', reason });

type BoundRun = Awaited<ReturnType<typeof bindExecution>>;
/** A denied Run says why; any other unbound status means Usage already holds another Run. */
const refusalOf = (bound: Exclude<BoundRun, { status: 'bound' }>): string =>
  bound.status === 'denied' ? bound.reason : 'run_conflict';

/**
 * Binds the exact Run (DUR §6) in Usage and in `executor_ref` in one finance transaction,
 * after the composition of the admitted configuration revision was recomputed and found
 * unchanged. The same Run again
 * replays, unless an erasure is pending: then it is refused. An unknown commit is rerun once.
 */
export async function bindAttempt(
  db: Db,
  deps: BindAttemptDeps,
  input: { readonly attemptId: string; readonly run: RunRef },
): Promise<FinanceResult<BoundAttempt>> {
  const readCapture = deps.readCapture ?? readCaptureForAdmission;
  const bind = deps.bindExecution ?? bindExecution;
  const executorRef = executorRefOf(input.run);
  const run = () =>
    financeTransaction(db, async (tx, fin): Promise<BoundAttempt> => {
      const { rows } = await tx.execute<{
        story_id: string;
        purpose: string;
        composition_digest: string | null;
        status: string;
        executor_ref: string | null;
        usage_operation_id: string | null;
        admission_id: string;
        configuration_revision: number;
        opening_policy: 'continue' | 'hold' | null;
        erasure_pending: boolean;
      }>(sql`
        select m.story_id, m.purpose, m.composition_digest, a.status, a.executor_ref,
               a.usage_operation_id, a.admission_id, m.opening_policy,
               m.configuration_revision,
               a.erasure_pending_at is not null as erasure_pending
        from story_play_attempt a
        join story_play_admission m on m.id = a.admission_id
        where a.id = ${input.attemptId}
        for no key update of a`);
      const attempt = rows[0];
      if (attempt === undefined) {
        return refused('attempt_missing');
      }
      if (
        attempt.executor_ref !== null &&
        attempt.executor_ref !== executorRef
      ) {
        return refused('run_conflict');
      }
      if (attempt.status !== 'running') {
        return refused('attempt_not_running');
      }
      // No mission is handed out after an erasure; the caller abandons the attempt.
      if (attempt.erasure_pending) {
        return refused('content-erased');
      }

      const purpose = WRITER_PURPOSES.find((p) => p === attempt.purpose);
      const operationId = attempt.usage_operation_id;
      if (operationId === null || purpose === undefined) {
        return refused(
          operationId === null ? 'operation_missing' : 'manifest_mismatch',
        );
      }
      const storyMode = await readStoryExecutionMode(tx, attempt.story_id);
      if (storyMode === undefined) {
        return refused('manifest_mismatch');
      }
      const operation = await readOperation(tx, { operationId });
      if (operation?.mode !== storyMode) {
        return refused('manifest_mismatch');
      }
      const policy = requirePolicyForMode(deps.authority, storyMode);
      // The admitted composition pins the route and the caps.
      if (
        !(await admittedCompositionHolds(
          attempt.composition_digest,
          policy,
          purpose,
          await readCapture(
            tx,
            attempt.story_id,
            attempt.configuration_revision,
          ),
        ))
      ) {
        return refused('manifest_mismatch');
      }

      const bound = await bind(tx, fin, {
        operationId,
        execution: executorRef,
      });
      // A conflict: Usage already holds another Run for the operation.
      if (bound.status !== 'bound') {
        return refused(refusalOf(bound));
      }
      const deadline = new Date(operation.deadline).toISOString();
      await tx.execute(sql`
        update story_play_attempt
        set executor_ref = ${executorRef}, start_state = 'started',
            deadline = ${deadline}::timestamptz
        where id = ${input.attemptId}`);
      // One working set per attempt, over the then-current base (WSP-E2-D1); a replay keeps it.
      await tx.execute(sql`
        insert into working_set (id, attempt_id, collection_id, base_edition)
        select gen_random_uuid(), ${input.attemptId}, s.managed_collection_id,
               (select max(e.edition) from collection_edition e
                 where e.collection_id = s.managed_collection_id)
        from story s where s.id = ${attempt.story_id}
        on conflict (attempt_id) do nothing`);
      return {
        kind: 'bound',
        storyId: attempt.story_id,
        userId: operation.actorId,
        purpose,
        executorRef,
        admissionId: attempt.admission_id,
        openingPolicy: attempt.opening_policy,
        deadline,
      };
    });
  const first = await run();
  return first.status === 'commitUnknown' ? run() : first;
}
