// The real collaborators a call's services are built from, over one test's database and Usage.
import type { Db } from '@offscreen/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  createUsageServices,
  type UsageServices,
} from '@offscreen/usage/composition';
import { CallBudgetService } from '../../src/calls/budget/call-budget.service.js';
import { ModelCallRepository } from '../../src/calls/record/model-call.repository.js';
import { CallTelemetryClient } from '../../src/telemetry/call-telemetry.client.js';

export function callParts(deps: {
  readonly db: Db;
  readonly usage?: UsageServices | undefined;
}) {
  const texts = createTextStore();
  const rows = new ModelCallRepository(deps.db);
  const budget = new CallBudgetService(
    deps.db,
    deps.usage ?? createUsageServices(),
    rows,
    new CallTelemetryClient(),
    texts,
  );
  return { texts, rows, budget };
}
