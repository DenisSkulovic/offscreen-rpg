import { sql } from 'drizzle-orm';
import { AuthorityDenied } from '@offscreen/stories';
import {
  closeOperation,
  financeTransaction,
  readOperation,
  type FinanceResult,
  type OperationView,
} from '@offscreen/usage/composition';
import type { Db } from '@offscreen/db';
import { lockContentScopeShared } from '../../content/locks.js';
import { isClearedForRetry } from '../../commands/retry.js';

export type HeldReason =
  | 'unsettled_attempt'
  | 'open_incident'
  | 'finance_not_cleared'
  | 'unresolved_tool_effect';

export type CloseVerdict =
  | { readonly status: 'failed_known' }
  | { readonly status: 'held'; readonly reason: HeldReason };

const held = (reason: HeldReason): CloseVerdict => ({ status: 'held', reason });

/**
 * The `failed_known` predicate (DUR §7.2, §8; H-DUR-05): every physical attempt is
 * `settled` or `released`, the closed operation has no open flag, and no tool effect is
 * unresolved. A core outcome or a cleanup claim is never an input.
 */
export function closeVerdict(
  operation: Pick<OperationView, 'closedAt' | 'attempts'>,
  unresolvedToolEffect: boolean,
): CloseVerdict {
  if (
    operation.attempts.some(
      ({ state }) => state !== 'settled' && state !== 'released',
    )
  ) {
    return held('unsettled_attempt');
  }
  if (operation.attempts.some(({ flags }) => flags.length > 0)) {
    return held('open_incident');
  }
  if (!isClearedForRetry(operation)) {
    return held('finance_not_cleared');
  }
  if (unresolvedToolEffect) {
    return held('unresolved_tool_effect');
  }
  return { status: 'failed_known' };
}

export interface CloseAttemptInput {
  readonly attemptId: string;
  /** The exact executor the attempt was handed to. */
  readonly executorRef: string;
  /** Recorded only if the attempt ends `failed_known`; a sealed attempt ignores it. */
  readonly outcome: { readonly failureCode: string };
}

export interface CloseAttemptDeps {
  /** Usage operations; replaced only by unit tests. */
  readonly closeOperation?: typeof closeOperation;
}

export type ClosedAttempt =
  | { readonly kind: 'sealed' }
  | { readonly kind: 'published' }
  | { readonly kind: 'failed_known'; readonly failureCode: string | null }
  | { readonly kind: 'held'; readonly reason: HeldReason }
  /** Usage refused the close; nothing was written. */
  | { readonly kind: 'close_refused'; readonly reason: string };

/**
 * Closes the attempt's Usage operation to new effects and classifies the attempt, in one
 * finance transaction: scope lock, attempt row, step rows. It writes no observation. The
 * stored status decides `sealed`, never the caller. Like recovery it needs the executor,
 * not play authority. `published` and `failed_known` replay without a write; `held` is
 * classified again. An unknown commit is rerun once.
 */
export async function closeAttempt(
  db: Db,
  input: CloseAttemptInput,
  deps: CloseAttemptDeps = {},
): Promise<FinanceResult<ClosedAttempt>> {
  return closeAttemptCore(db, input, deps);
}

/**
 * Ends an attempt that no Run ever bound (a refused bind). Usage reserves nothing without a
 * bound Run, so the close releases nothing; an attempt that has an executor is refused.
 */
export async function closeUnboundAttempt(
  db: Db,
  input: Pick<CloseAttemptInput, 'attemptId' | 'outcome'>,
  deps: CloseAttemptDeps = {},
): Promise<FinanceResult<ClosedAttempt>> {
  return closeAttemptCore(db, { ...input, executorRef: null }, deps);
}

async function closeAttemptCore(
  db: Db,
  input: Omit<CloseAttemptInput, 'executorRef'> & {
    readonly executorRef: string | null;
  },
  deps: CloseAttemptDeps,
): Promise<FinanceResult<ClosedAttempt>> {
  const close = deps.closeOperation ?? closeOperation;
  const run = () =>
    financeTransaction(db, async (tx, fin): Promise<ClosedAttempt> => {
      const owner = await tx.execute<{ story_id: string }>(sql`
        select m.story_id from story_play_attempt a
        join story_play_admission m on m.id = a.admission_id
        where a.id = ${input.attemptId}`);
      if (owner.rows[0] === undefined) {
        throw new AuthorityDenied();
      }
      await lockContentScopeShared(tx, owner.rows[0].story_id);

      const { rows } = await tx.execute<{
        status: string;
        executor_ref: string | null;
        usage_operation_id: string | null;
        failure_code: string | null;
      }>(sql`
        select status, executor_ref, usage_operation_id, failure_code
        from story_play_attempt where id = ${input.attemptId}
        for no key update`);
      const attempt = rows[0];
      if (attempt?.executor_ref !== input.executorRef) {
        throw new AuthorityDenied();
      }
      if (attempt.status === 'published') {
        return { kind: 'published' };
      }
      if (attempt.status === 'failed_known') {
        return { kind: 'failed_known', failureCode: attempt.failure_code };
      }

      const operationId = attempt.usage_operation_id;
      if (operationId === null) {
        throw new Error('story play attempt has no funded operation');
      }
      // A sealed attempt is delivered; every other close is a failure, which the account
      // does not pay for.
      const closed = await close(tx, fin, {
        operationId,
        execution: input.executorRef,
        outcome: attempt.status === 'sealed' ? 'delivered' : 'failed',
      });
      if (closed.status !== 'closed') {
        return {
          kind: 'close_refused',
          reason: closed.status === 'denied' ? closed.reason : closed.status,
        };
      }
      const inspected = await readOperation(tx, { operationId });
      if (inspected === undefined) {
        throw new Error('story play operation is missing');
      }

      // Usage released its reserved tries without knowing the step rows.
      const released = inspected.attempts
        .filter(({ state }) => state === 'released')
        .map(({ attemptId }) => attemptId);
      if (released.length > 0) {
        await tx.execute(sql`
          update story_play_step
          set status = 'failed', reason = 'released_unsent', terminal_at = now()
          where attempt_id = ${input.attemptId} and status = 'reserved'
            and usage_attempt_id = any(${sql.param(released)}::uuid[])`);
      }

      if (attempt.status === 'sealed') {
        return { kind: 'sealed' };
      }

      const effects = await tx.execute(sql`
        select 1 from story_play_tool_effect
        where attempt_id = ${input.attemptId}
          and status in ('reserved', 'invoked', 'unknown')
        limit 1`);
      const verdict = closeVerdict(inspected, effects.rows.length > 0);
      if (verdict.status === 'held') {
        await tx.execute(sql`
          update story_play_attempt set status = 'held', held_reason = ${verdict.reason}
          where id = ${input.attemptId}`);
        return { kind: 'held', reason: verdict.reason };
      }
      await tx.execute(sql`
        update story_play_attempt
        set status = 'failed_known', failure_code = ${input.outcome.failureCode},
            held_reason = null, terminal_at = now()
        where id = ${input.attemptId}`);
      return { kind: 'failed_known', failureCode: input.outcome.failureCode };
    });
  const first = await run();
  return first.status === 'commitUnknown' ? run() : first;
}
