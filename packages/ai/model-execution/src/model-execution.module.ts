import type { Db } from '@offscreen/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { UsageServices } from '@offscreen/usage/composition';
import { CallBudgetService } from './calls/budget/call-budget.service.js';
import { ModelCallService } from './calls/model-call.service.js';
import { ModelCallRepository } from './calls/record/model-call.repository.js';
import { CostReconciliationService } from './reconciliation/cost-reconciliation.service.js';
import type { CostSupplier } from './reconciliation/reconciliation.types.js';
import { CallTelemetryClient } from './telemetry/call-telemetry.client.js';

/** What the application supplies. */
interface ModelExecutionSetup {
  readonly db: Db;
  readonly usage: UsageServices;
  readonly clock: () => Date;
  /** Whose records correct estimated costs; without one, reconciliation does nothing. */
  readonly suppliers?: readonly CostSupplier[] | undefined;
}

export interface ModelExecutionServices {
  readonly calls: ModelCallService;
  readonly budget: CallBudgetService;
  readonly reconciliation: CostReconciliationService;
}

/** Creates the services of funded text-model calls and connects them. */
export function createModelExecutionServices({
  db,
  usage,
  clock,
  suppliers = [],
}: ModelExecutionSetup): ModelExecutionServices {
  const texts = createTextStore();
  const rows = new ModelCallRepository(db);
  const budget = new CallBudgetService(
    db,
    usage,
    rows,
    new CallTelemetryClient(),
    texts,
  );
  return {
    calls: new ModelCallService(db, rows, budget, clock, texts),
    budget,
    reconciliation: new CostReconciliationService(db, usage, suppliers),
  };
}
