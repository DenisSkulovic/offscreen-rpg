import type { Db } from '@offscreen/db';
import type { UsageServices } from '@offscreen/usage/composition';
import { CallDispatchService } from './funded-call/call-dispatch.service.js';
import { CallRecordService } from './funded-call/call-record.service.js';
import { CallReplayService } from './funded-call/call-replay.service.js';
import { CallReservationService } from './funded-call/call-reservation.service.js';
import { CallSendService } from './funded-call/call-send.service.js';
import { EffectRecordService } from './funded-call/effect-record.service.js';
import { ModelCallRepository } from './funded-call/model-call.repository.js';
import { ModelCallService } from './funded-call/model-call.service.js';
import { StepService } from './funded-call/step.service.js';
import { OpenCallService } from './open-calls/open-call.service.js';
import { CostReconciliationService } from './reconciling-costs/cost-reconciliation.service.js';
import type { CostSupplier } from './reconciling-costs/reconciliation.types.js';
import { AttemptSettlementService } from './settling/attempt-settlement.service.js';
import { CallSettlementService } from './settling/call-settlement.service.js';
import { ModelFinanceService } from './settling/finance.service.js';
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
  readonly steps: StepService;
  readonly openCalls: OpenCallService;
  readonly reconciliation: CostReconciliationService;
}

/** Creates the services of funded text-model calls and connects them. */
export function createModelExecutionServices({
  db,
  usage,
  clock,
  suppliers = [],
}: ModelExecutionSetup): ModelExecutionServices {
  const rows = new ModelCallRepository(db);
  const finance = new ModelFinanceService(db, usage.finance);
  const attempts = new AttemptSettlementService(usage);
  const telemetry = new CallTelemetryClient();
  const openCalls = new OpenCallService(finance, rows, attempts, telemetry);
  const replay = new CallReplayService(db, rows, openCalls, telemetry);
  const sender = new CallSendService(
    new EffectRecordService(finance, usage.settlement),
    new CallSettlementService(finance, attempts, rows, clock),
    replay,
    telemetry,
  );
  const reservations = new CallReservationService(
    finance,
    usage.attempts,
    rows,
    telemetry,
  );
  const calls = new ModelCallService(
    new CallRecordService(db, rows, clock),
    new CallDispatchService(reservations, sender, clock, telemetry),
    replay,
    telemetry,
  );
  return {
    calls,
    steps: new StepService(calls),
    openCalls,
    reconciliation: new CostReconciliationService(db, usage, suppliers),
  };
}
