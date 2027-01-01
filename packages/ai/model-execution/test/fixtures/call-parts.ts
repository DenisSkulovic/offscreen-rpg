// The real collaborators a call's services are built from, over one test's database and Usage.
import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  createUsageServices,
  type UsageServices,
} from '@offscreen/usage/composition';
import { CallBudgetService } from '../../src/budget/call-budget.service.js';
import { CallTransactionService } from '../../src/budget/call-transaction.service.js';
import { CallRecordService } from '../../src/record/call-record.service.js';
import { ModelCallRepository } from '../../src/record/model-call.repository.js';
import { CallLogClient } from '../../src/telemetry/call-log.client.js';
import { CallTelemetryClient } from '../../src/telemetry/call-telemetry.client.js';
import { recordingLogger } from './call-world.js';

export function callParts(deps: {
  readonly db: Db;
  readonly usage?: UsageServices | undefined;
  readonly logger?: Pick<Logger, 'warn' | 'error'> | undefined;
}) {
  const texts = createTextStore();
  const log = new CallLogClient(deps.logger ?? recordingLogger());
  const rows = new ModelCallRepository(deps.db);
  const usage = deps.usage ?? createUsageServices();
  const budget = new CallBudgetService(
    new CallTransactionService(deps.db, usage.finance),
    usage,
    rows,
    new CallTelemetryClient(),
    texts,
    log,
  );
  const record = new CallRecordService(deps.db, rows, texts, log);
  return { texts, rows, record, budget, log };
}
