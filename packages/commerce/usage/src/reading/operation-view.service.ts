import type { Executor } from '@offscreen/db';
import { canonicalDecimal, parseDecimal } from '../money/money.rules.js';
import { toAttemptView } from './operation-view.mapper.js';
import type {
  OperationSelector,
  OperationViewRepository,
} from './operation-view.repository.js';
import { sortByRoute, totalAllocations } from './operation-view.rules.js';
import type { AttemptView, OperationView } from './operation-view.types.js';

/* Read-only: it takes no lock and writes nothing. */
export class OperationViewService {
  constructor(private readonly views: OperationViewRepository) {}

  /** USG-35: one operation by id or task key, with its attempts and totals. */
  async readOperation(
    db: Executor,
    by: OperationSelector,
  ): Promise<OperationView | undefined> {
    const op = await this.views.findOperation(db, by);
    if (op === undefined) {
      return undefined;
    }
    const attempts = await this.readAttempts(db, op.id);
    const costUsd = await this.views.sumCostUsd(db, op.id);
    const allocations = sortByRoute(
      await this.views.readAllocations(db, op.id),
    );
    return {
      operationId: op.id,
      taskKey: op.taskKey,
      mode: op.mode,
      accountId: op.accountId,
      actorId: op.actorId,
      purpose: op.purpose,
      storyId: op.storyId,
      execution: op.execution,
      capMicrousd: op.capMicrousd,
      maxAttempts: op.maxAttempts,
      deadline: op.deadline,
      openedAt: op.openedAt,
      closedAt: op.closedAt,
      outcome: op.outcome,
      settledUsd: canonicalDecimal(parseDecimal(costUsd ?? '0')),
      ...totalAllocations(op.closedAt !== null, allocations),
      allocations,
      attempts,
    };
  }

  /** An operation's attempts in creation order, with who settled each. */
  private async readAttempts(
    db: Executor,
    operationId: string,
  ): Promise<AttemptView[]> {
    const attempts = await this.views.readAttempts(db, operationId);
    const charges = await this.views.readReporters(db, operationId);
    return attempts.map((a) =>
      toAttemptView(
        a,
        charges.find((x) => x.attemptId === a.id)?.reporter ?? null,
      ),
    );
  }
}
