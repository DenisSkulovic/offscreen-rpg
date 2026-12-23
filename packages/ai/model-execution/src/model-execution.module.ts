import type { Db } from '@offscreen/db';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { UsageServices } from '@offscreen/usage/composition';
import { ImageJobAuthorizationService } from './image-job/authorization.service.js';
import { ImageJobCompletionService } from './image-job/completion.service.js';
import { ImageDeliveryService } from './image-job/delivery.service.js';
import { ImageJobDispatchService } from './image-job/dispatch.service.js';
import { ImageDisposalDrainService } from './image-job/disposal-drain.service.js';
import { ImageJobDisposalRepository } from './image-job/disposal.repository.js';
import { ImageStoreService } from './image-job/image-store.service.js';
import { ImageJobRepository } from './image-job/image-job.repository.js';
import type {
  ImageGenerators,
  ImageJobConsumer,
} from './image-job/image-job.types.js';
import { JobEndingService } from './image-job/job-ending.service.js';
import { JobFundingService } from './image-job/job-funding.service.js';
import { JobImageService } from './image-job/job-image.service.js';
import { ImageJobRecordService } from './image-job/job-record.service.js';
import { JobTransactionService } from './image-job/job-transaction.service.js';
import { ImageSendGateService } from './image-job/send-gate.service.js';
import { ImageSendService } from './image-job/send.service.js';
import { ImageJobSubmissionService } from './image-job/submission.service.js';
import { ImageJobTrackingService } from './image-job/tracking.service.js';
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
  /** The consumer's records of image jobs. */
  readonly imageJobs: ImageJobRecordService;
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
    imageJobs: new ImageJobRecordService(
      new ImageJobRepository(db, clock),
      new ImageJobDisposalRepository(db),
    ),
  };
}

/** What a consumer supplies to run image jobs. */
interface ImageJobSetup {
  readonly db: Db;
  readonly usage: UsageServices;
  readonly clock: () => Date;
  readonly generators: ImageGenerators;
  readonly storage: ObjectStorage;
  readonly consumer: ImageJobConsumer;
}

export interface ImageJobServices {
  readonly submission: ImageJobSubmissionService;
  readonly tracking: ImageJobTrackingService;
}

/** Creates the services of an image job's steps and connects them (MEX-30). */
export function createImageJobServices({
  db,
  usage,
  clock,
  generators,
  storage,
  consumer,
}: ImageJobSetup): ImageJobServices {
  const jobs = new ImageJobRepository(db, clock);
  const disposals = new ImageJobDisposalRepository(db);
  const transactions = new JobTransactionService(
    new ModelFinanceService(db, usage.finance),
    consumer,
  );
  const funding = new JobFundingService(
    db,
    usage,
    new AttemptSettlementService(usage),
  );
  const ending = new JobEndingService(transactions, funding, jobs, disposals);
  const dispatch = new ImageJobDispatchService(
    funding,
    ending,
    new ImageSendGateService(transactions, jobs, ending, clock),
    new ImageSendService(db, jobs, disposals, ending),
  );
  const completion = new ImageJobCompletionService(
    transactions,
    funding,
    ending,
    new ImageDeliveryService(
      transactions,
      funding,
      jobs,
      new ImageStoreService(storage, disposals),
    ),
  );
  return {
    submission: new ImageJobSubmissionService(
      jobs,
      new ImageJobAuthorizationService(
        transactions,
        funding,
        ending,
        generators,
      ),
      dispatch,
      generators,
    ),
    tracking: new ImageJobTrackingService(jobs, generators, clock, completion),
  };
}

export interface StoredImageServices {
  readonly images: JobImageService;
  readonly disposals: ImageDisposalDrainService;
}

/** Creates the services that read and delete the stored images of jobs. */
export function createStoredImageServices({
  db,
  generators,
  storage,
}: {
  readonly db: Db;
  readonly generators: ImageGenerators;
  readonly storage: ObjectStorage;
}): StoredImageServices {
  return {
    images: new JobImageService(
      new ImageJobRepository(db, () => new Date()),
      storage,
    ),
    disposals: new ImageDisposalDrainService(
      new ImageJobDisposalRepository(db),
      generators,
      storage,
    ),
  };
}
