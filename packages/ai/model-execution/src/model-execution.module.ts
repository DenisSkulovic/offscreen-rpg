import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { UsageServices } from '@offscreen/usage/composition';
import { CallBudgetService } from './budget/call-budget.service.js';
import { CallTransactionService } from './budget/call-transaction.service.js';
import { ModelCallService } from './model-call.service.js';
import { CallRecordService } from './record/call-record.service.js';
import { ModelCallRepository } from './record/model-call.repository.js';
import { CostReconciliationService } from './reconciliation/cost-reconciliation.service.js';
import type { CostSupplier } from './reconciliation/reconciliation.types.js';
import { CallLogClient } from './telemetry/call-log.client.js';
import { CallTelemetryClient } from './telemetry/call-telemetry.client.js';

/** What the application supplies. */
interface ModelExecutionSetup {
  readonly db: Db;
  readonly usage: UsageServices;
  readonly clock: () => Date;
  /** Where everything the services log is written (MEX-208). */
  readonly logger: Pick<Logger, 'warn' | 'error'>;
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
  logger,
  suppliers = [],
}: ModelExecutionSetup): ModelExecutionServices {
  const texts = createTextStore();
  const rows = new ModelCallRepository(db);
  const log = new CallLogClient(logger);
  const record = new CallRecordService(db, rows, texts, log);
  const budget = new CallBudgetService(
    new CallTransactionService(db, usage.finance),
    usage,
    rows,
    new CallTelemetryClient(),
    texts,
    log,
  );
  return {
    calls: new ModelCallService(record, budget, clock, texts, log),
    budget,
    reconciliation: new CostReconciliationService(db, usage, suppliers, log),
  };
}
