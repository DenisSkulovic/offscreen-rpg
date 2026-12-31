import type { AttemptRow } from '../../attempts/attempt.types.js';
import type { AttemptService } from '../../attempts/attempt.service.js';
import type { StoryHostClient } from '../../story/story-host.client.js';
import type { ExecutionPolicy } from '../../story/story-play.types.js';
import {
  decideFailure,
  decidePlan,
  DEFAULT_RECOVERY_LIMITS,
  hasEnded,
  type RecoveryPlan,
} from './recovery.rules.js';
import type { RecoveryLimits, UpkeepTask } from './recovery.types.js';

/** What recovery asks of the publication of a sealed attempt. */
interface RecoveryPublication {
  publish(attemptId: string, executionRef: string): Promise<unknown>;
}

type EndingPlan = Extract<RecoveryPlan, { onceEnded: 'publish' | 'settle' }>;

/** The periodic pass that starts, finishes or ends what was left behind. */
export class RecoveryService {
  constructor(
    private readonly attempts: Pick<
      AttemptService,
      | 'listUnfinished'
      | 'markExamined'
      | 'describe'
      | 'settleLostCalls'
      | 'fail'
    >,
    private readonly publication: RecoveryPublication,
    private readonly host: Pick<
      StoryHostClient,
      'startAttempt' | 'lookupExecution'
    >,
    private readonly upkeep: readonly UpkeepTask[],
    private readonly policy: ExecutionPolicy,
    private readonly clock: () => Date,
  ) {}

  /**
   * One bounded pass (SP-110): the unfinished attempts, then every other left work beside them,
   * whatever becomes of the others (SP-317). The pass stops taking rows when `signal` aborts
   * (SP-114).
   */
  async recover(
    limits: Partial<RecoveryLimits>,
    signal: AbortSignal,
  ): Promise<void> {
    const rows = limits.rows ?? DEFAULT_RECOVERY_LIMITS.rows;
    const passes = await Promise.allSettled([
      this.recoverAttempts(rows, signal),
      ...this.upkeep.map((task) => task({ rows }, signal)),
    ]);
    const failed = passes.flatMap((pass) =>
      pass.status === 'rejected' ? [pass.reason as unknown] : [],
    );
    if (failed.length > 0) {
      throw new AggregateError(failed, 'a recovery pass failed in part');
    }
  }

  /**
   * The non-final attempts recovery examined least recently first, up to the row limit (SP-116).
   * Each row is its own unit: one that throws does not stop the others, and its error is raised
   * after the pass. Recovery never sends, regenerates or retries a model call.
   */
  private async recoverAttempts(
    rows: number,
    signal: AbortSignal,
  ): Promise<void> {
    const batch = await this.attempts.listUnfinished(rows);
    const errors: unknown[] = [];
    for (const row of batch) {
      if (signal.aborted) {
        break;
      }
      try {
        // The attempt's turn is taken before it is examined, so an examination that throws still yields.
        await this.attempts.markExamined(row.id);
        await this.recoverOne(row);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'recovery of some attempts failed');
    }
  }

  /** Does what the plan says; anything but a start waits for the attempt's execution to end (SP-111). */
  private async recoverOne(row: AttemptRow): Promise<void> {
    const plan = decidePlan(row, this.clock());
    if ('now' in plan) {
      await (plan.now === 'start'
        ? this.host.startAttempt(row.id, row.actorId)
        : undefined);
      return;
    }
    if (!(await this.hasExecutionEnded(row))) {
      return;
    }
    if (plan.onceEnded !== 'expire') {
      await this.endAttempt(row, plan);
      return;
    }
    await this.attempts.fail(
      { attemptId: row.id, operationId: row.operationId, executionRef: null },
      'deadline',
    );
  }

  private async hasExecutionEnded(row: AttemptRow): Promise<boolean> {
    const answer = await this.host.lookupExecution({
      attemptId: row.id,
      executionRef: row.executionRef,
    });
    return hasEnded(answer, row, this.clock());
  }

  /**
   * SP-110: ends an attempt whose execution ended. The calls it left open are settled first; then a
   * sealed one is published and any other fails (SP-112).
   */
  private async endAttempt(row: AttemptRow, plan: EndingPlan): Promise<void> {
    const { execution } = plan;
    const found = await this.attempts.describe(row);
    if (found === undefined) {
      return;
    }
    await this.attempts.settleLostCalls({
      id: row.id,
      storyId: found.storyId,
      operationId: row.operationId,
      executionRef: execution,
    });
    if (plan.onceEnded === 'publish') {
      // The sealed proposal is all a publication needs.
      await this.publication.publish(row.id, execution);
      return;
    }
    const { deadlineMs } = this.policy[found.kind][found.mode];
    await this.attempts.fail(
      {
        attemptId: row.id,
        operationId: row.operationId,
        executionRef: execution,
      },
      decideFailure(row.startedAt, deadlineMs, this.clock()),
    );
  }
}
