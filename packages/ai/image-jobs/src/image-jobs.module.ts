import type { Db } from '@offscreen/db';
import type { ObjectStorage } from '@offscreen/object-storage';
import type { UsageServices } from '@offscreen/usage/composition';
import { ImageJobCompletionService } from './image-job-completion.service.js';
import { ImageJobRecordsService } from './image-job-records.service.js';
import { ImageJobRepository } from './image-job.repository.js';
import { ImageJobTransactionService } from './image-job-transaction.service.js';
import type { ImageGenerators, ImageJobConsumer } from './image-job.types.js';
import { StoredImageService } from './stored-image.service.js';
import { ImageJobSubmissionService } from './image-job-submission.service.js';

/** What the application supplies to read and write the records of image jobs. */
interface ImageJobRecordSetup {
  readonly db: Db;
  readonly clock: () => Date;
  /** By route key, to quote a job; without them nothing is quoted (IMJ-54). */
  readonly generators?: ImageGenerators | undefined;
  /** Where job images are read from; without it none is read (IMJ-54). */
  readonly storage?: ObjectStorage | undefined;
}

export interface ImageJobRecordServices {
  /** The consumer's records of image jobs, their quotes and their images. */
  readonly imageJobs: ImageJobRecordsService;
}

/** Creates the service a consumer opens, lists, queues and reads its jobs with. */
export function createImageJobRecordServices({
  db,
  clock,
  generators,
  storage,
}: ImageJobRecordSetup): ImageJobRecordServices {
  return {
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

/** Creates the services of an image job's steps and connects them (IMJ-5). */
export function createImageJobServices({
  db,
  usage,
  clock,
  generators,
  storage,
  consumer,
}: ImageJobSetup): ImageJobServices {
  const jobs = new ImageJobRepository(db, clock);
  const transactions = new ImageJobTransactionService(
    db,
    usage,
    consumer,
    jobs,
  );
  const completion = new ImageJobCompletionService(
    transactions,
    jobs,
    generators,
    new StoredImageService(jobs, generators, storage),
    clock,
  );
  return {
    submission: new ImageJobSubmissionService(
      transactions,
      jobs,
      generators,
      clock,
    ),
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
