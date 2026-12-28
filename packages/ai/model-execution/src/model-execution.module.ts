import type { Db } from '@offscreen/db';
import type { ObjectStorage } from '@offscreen/object-storage';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { UsageServices } from '@offscreen/usage/composition';
import { CallBudgetService } from './calls/budget/call-budget.service.js';
import { ImageJobCompletionService } from './images/completion/image-job-completion.service.js';
import { ModelCallService } from './calls/model-call.service.js';
import { ImageJobRepository } from './images/image-job.repository.js';
import { ImageJobRecordsService } from './images/image-job-records.service.js';
import { ImageJobService } from './images/image-job.service.js';
import type {
  ImageGenerators,
  ImageJobConsumer,
} from './images/image-job.types.js';
import { ModelCallRepository } from './calls/record/model-call.repository.js';
import { CostReconciliationService } from './reconciliation/cost-reconciliation.service.js';
import type { CostSupplier } from './reconciliation/reconciliation.types.js';
import { StoredImageService } from './images/storage/stored-image.service.js';
import { ImageJobSubmissionService } from './images/submission/image-job-submission.service.js';
import { CallTelemetryClient } from './telemetry/call-telemetry.client.js';

/** What the application supplies. */
interface ModelExecutionSetup {
  readonly db: Db;
  readonly usage: UsageServices;
  readonly clock: () => Date;
  /** Whose records correct estimated costs; without one, reconciliation does nothing. */
  readonly suppliers?: readonly CostSupplier[] | undefined;
  /** By route key, to quote an image job; without them `imageJobs` quotes nothing (MEX-166). */
  readonly generators?: ImageGenerators | undefined;
  /** Where job images are read from; without it `imageJobs` reads nothing (MEX-166). */
  readonly storage?: ObjectStorage | undefined;
}

export interface ModelExecutionServices {
  readonly calls: ModelCallService;
  readonly budget: CallBudgetService;
  readonly reconciliation: CostReconciliationService;
  /** The consumer's records of image jobs, their quotes and their images. */
  readonly imageJobs: ImageJobRecordsService;
}

/** Creates the services of funded text-model calls and connects them. */
export function createModelExecutionServices({
  db,
  usage,
  clock,
  suppliers = [],
  generators,
  storage,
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
    imageJobs: new ImageJobRecordsService(
      new ImageJobRepository(db, clock),
      generators,
      storage,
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
  readonly completion: ImageJobCompletionService;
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
  const records = new ImageJobService(db, usage, consumer, jobs);
  const completion = new ImageJobCompletionService(
    records,
    jobs,
    generators,
    new StoredImageService(jobs, generators, storage),
  );
  return {
    submission: new ImageJobSubmissionService(records, jobs, generators, clock),
    completion,
  };
}

export interface StoredImageServices {
  readonly images: StoredImageService;
}

/** Creates the service that reads and deletes the stored images of jobs, without the consumer's hooks. */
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
    images: new StoredImageService(
      new ImageJobRepository(db, () => new Date()),
      generators,
      storage,
    ),
  };
}
