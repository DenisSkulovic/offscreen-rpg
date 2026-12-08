import { sql, type SQL } from 'drizzle-orm';
import { financeTransaction } from '@offscreen/usage/composition';
import {
  admitOpeningInTransaction,
  type OpeningAdvanceResult,
} from '../admission/opening.js';
import { closeAttempt, type closeUnboundAttempt } from '../attempts/close.js';
import { publishAttempt } from '../attempts/publish.js';
import {
  startAttempt,
  type StartAdmittedDeps,
  type StartOutcome,
} from '../execution/start.js';
import type { StoryPlayAuthorityDeps } from '../execution/usage-binding.js';
import {
  advanceErasure,
  recordedExecutionState,
  type ErasurePending,
} from './executions.js';

/*
 * One bounded reconciliation pass (DUR §6, §7.2). Competing passes are safe: every action
 * is idempotent under its own owner's locks. The only unbound attempt it ends is one with
 * an erasure pending whose Workflow is already over.
 * Rows are taken at random, because rows that can stay stuck (a refused bind, an
 * unresolvable hold) would otherwise fill an oldest-first batch for good.
 */

export const RECONCILE_BATCH = 50;
/** `held` keeps no failure code, so a hold that clears gets this one. */
export const HELD_RESOLVED_CODE = 'held_resolved';
/** The Workflow ended without closing its attempt. */
export const EXECUTION_ENDED_CODE = 'execution_ended';

/** Funded attempts still unstarted after the request's own start had its chance. */
export const pendingStartsQuery = (): SQL => sql`
  select id from story_play_attempt
  where status = 'running' and start_state = 'pending'
    and usage_operation_id is not null
    and start_requested_at < now() - interval '30 seconds'
  order by random() limit ${RECONCILE_BATCH}`;

/** Published foundations that should continue and have no opening admission yet. */
export const dueOpeningsQuery = (): SQL => sql`
  select m.id from story_play_admission m
  join story_publication p on p.admission_id = m.id and p.kind = 'foundation'
  where m.purpose = 'initialization' and m.opening_policy = 'continue'
    and m.opening_block is null
    and not exists (
      select 1 from story_play_admission o
      where o.story_id = m.story_id and o.base_sequence = p.sequence)
  order by random() limit ${RECONCILE_BATCH}`;

export const heldAttemptsQuery = (): SQL => sql`
  select a.id, a.executor_ref, m.story_id from story_play_attempt a
  join story_play_admission m on m.id = a.admission_id
  where a.status = 'held' and a.executor_ref is not null
    and a.usage_operation_id is not null
  order by random() limit ${RECONCILE_BATCH}`;

/**
 * Bound attempts still `running` or `sealed`; only those whose Run is over are acted on.
 * `expired` is past the 24 h run timeout, when a Run the server no longer knows is over.
 */
export const unclosedAttemptsQuery = (): SQL => sql`
  select a.id, a.status, a.executor_ref, m.story_id,
         a.start_requested_at < now() - interval '24 hours' as expired
  from story_play_attempt a
  join story_play_admission m on m.id = a.admission_id
  where a.status in ('running', 'sealed') and a.executor_ref is not null
    and a.usage_operation_id is not null
    and a.start_requested_at < now() - interval '30 seconds'
  order by random() limit ${RECONCILE_BATCH}`;

export const erasurePendingQuery = (): SQL => sql`
  select a.id, a.status, a.executor_ref is null as unbound, m.story_id,
         a.erasure_pending_at::text as marked
  from story_play_attempt a
  join story_play_admission m on m.id = a.admission_id
  where a.erasure_pending_at is not null
  order by random() limit ${RECONCILE_BATCH}`;

export interface ReconcileDeps
  extends StartAdmittedDeps, StoryPlayAuthorityDeps {
  /** Best effort, after a committed change. */
  readonly hints?:
    { storyChanged(storyId: string): void | Promise<void> } | undefined;
  /** Replaced only by unit tests. */
  readonly financeTransaction?: typeof financeTransaction;
  readonly admitOpening?: typeof admitOpeningInTransaction;
  readonly closeAttempt?: typeof closeAttempt;
  readonly closeUnboundAttempt?: typeof closeUnboundAttempt;
  readonly publishAttempt?: typeof publishAttempt;
}

export interface ReconcileReport {
  readonly started: number;
  readonly openingsAdmitted: number;
  readonly holdsResolved: number;
  /** Attempts whose Workflow is over, classified `held` or `failed_known`. */
  readonly attemptsClosed: number;
  /** Seals of ended Runs published by this pass. */
  readonly sealsPublished: number;
  readonly executionsDeleted: number;
  /** Rows that threw; each is retried by a later pass. */
  readonly failed: number;
}

/** Runs the five classes in turn; one row's failure does not stop the others. */
export async function reconcile(deps: ReconcileDeps): Promise<ReconcileReport> {
  const report = {
    started: 0,
    openingsAdmitted: 0,
    holdsResolved: 0,
    attemptsClosed: 0,
    sealsPublished: 0,
    executionsDeleted: 0,
    failed: 0,
  };
  const each = async <T extends Record<string, unknown>>(
    query: SQL,
    act: (row: T) => Promise<void>,
  ): Promise<void> => {
    const { rows } = await deps.db.execute(query);
    for (const row of rows as T[]) {
      try {
        await act(row);
      } catch (error) {
        report.failed += 1;
        deps.log('story play reconciliation of a row failed', error);
      }
    }
  };
  const hint = async (storyId: string): Promise<void> => {
    try {
      await deps.hints?.storyChanged(storyId);
    } catch {
      // The change is committed.
    }
  };
  const countStart = (outcome: StartOutcome): void => {
    if (outcome === 'started') report.started += 1;
  };

  await each<{ id: string }>(pendingStartsQuery(), async ({ id }) => {
    countStart(await startAttempt(deps, id));
  });

  await each<{ id: string }>(dueOpeningsQuery(), async ({ id }) => {
    const result = await (deps.financeTransaction ?? financeTransaction)(
      deps.db,
      (tx, fin): Promise<OpeningAdvanceResult> =>
        (deps.admitOpening ?? admitOpeningInTransaction)(tx, fin, deps, {
          initializationAdmissionId: id,
        }),
    );
    // Anything else wrote nothing, or may have: the next pass reads the rows again.
    if (result.status !== 'committed') return;
    const { value } = result;
    if (value.status === 'blocked') await hint(value.storyId);
    if (value.status !== 'admitted') return;
    report.openingsAdmitted += 1;
    await hint(value.storyId);
    countStart(await startAttempt(deps, value.attemptId));
  });

  await each<{ id: string; executor_ref: string; story_id: string }>(
    heldAttemptsQuery(),
    async (row) => {
      // The close predicate is the only judge; a hold that stands is written back.
      const result = await (deps.closeAttempt ?? closeAttempt)(deps.db, {
        attemptId: row.id,
        executorRef: row.executor_ref,
        outcome: { failureCode: HELD_RESOLVED_CODE },
      });
      if (result.status !== 'committed' || result.value.kind !== 'failed_known')
        return;
      report.holdsResolved += 1;
      await hint(row.story_id);
    },
  );

  // Before erasure, which deletes the Run this class asks about.
  await each<{
    id: string;
    executor_ref: string;
    story_id: string;
    expired: boolean;
  }>(unclosedAttemptsQuery(), async (row) => {
    const state = await recordedExecutionState(deps.client, row.executor_ref);
    if (state === 'open' || (state === 'absent' && !row.expired)) return;
    const owner = { attemptId: row.id, executorRef: row.executor_ref };
    // The stored status decides: a seal is published, anything else is classified.
    const closed = await (deps.closeAttempt ?? closeAttempt)(deps.db, {
      ...owner,
      outcome: { failureCode: EXECUTION_ENDED_CODE },
    });
    if (closed.status !== 'committed') return;
    const { kind } = closed.value;
    if (kind === 'held' || kind === 'failed_known') {
      report.attemptsClosed += 1;
      await hint(row.story_id);
    }
    if (kind !== 'sealed') return;
    // Blocked or refused leaves the seal for a later pass. Nothing is generated.
    const published = await (deps.publishAttempt ?? publishAttempt)(
      deps.db,
      owner,
    );
    if (published.kind !== 'published' || published.replayed) return;
    report.sealsPublished += 1;
    await hint(row.story_id);
  });

  await each<ErasurePending & Record<string, unknown> & { story_id: string }>(
    erasurePendingQuery(),
    async (row) => {
      const step = await advanceErasure(deps.client, deps.db, row, deps);
      if (step === 'deleted') report.executionsDeleted += 1;
      if (step !== 'attempt_closed') return;
      report.attemptsClosed += 1;
      await hint(row.story_id);
    },
  );

  return report;
}
