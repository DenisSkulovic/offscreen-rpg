// Opening a job, listing the jobs recovery must start, and reading a delivered image (MEX-28,
// MEX-46, MEX-50).
import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { ObjectStorage } from '@offscreen/object-storage';
import { modelImageJob } from '../db/tables.js';
import { IMAGE_JOB_DEADLINE_MS, objectKeyOf } from './policy.js';

/**
 * MEX-28: records one job in the consumer's transaction, after its Usage operation is open. The
 * route names the generator and is fixed from here on. Returns the job's id.
 */
export async function openImageJob(
  tx: Tx,
  input: {
    readonly operationId: string;
    /** Names the consumer, so that each lists only its own jobs (MEX-50). */
    readonly consumer: string;
    readonly subject: string;
    readonly route: string;
    readonly now: Date;
  },
): Promise<string> {
  const id = randomUUID();
  await tx.insert(modelImageJob).values({
    id,
    operationId: input.operationId,
    consumer: input.consumer,
    subject: input.subject,
    route: input.route,
    deadline: new Date(
      input.now.getTime() + IMAGE_JOB_DEADLINE_MS,
    ).toISOString(),
  });
  return id;
}

/** MEX-50: the consumer's jobs not yet ended, oldest first, up to `limit`. */
export function pendingImageJobs(
  db: Db,
  consumer: string,
  limit: number,
): Promise<{ jobId: string; subject: string }[]> {
  return db
    .select({ jobId: modelImageJob.id, subject: modelImageJob.subject })
    .from(modelImageJob)
    .where(
      and(
        eq(modelImageJob.consumer, consumer),
        eq(modelImageJob.state, 'pending'),
      ),
    )
    .orderBy(asc(modelImageJob.createdAt))
    .limit(limit);
}

/** A delivered job's stored image. */
export interface JobImage {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

/**
 * MEX-46: the delivered image of a job, or `not_found` when the job has none, the object is
 * absent or its digest differs from the recorded one.
 */
export async function readJobImage(
  db: Db,
  storage: ObjectStorage,
  jobId: string,
): Promise<JobImage | 'not_found'> {
  const [job] = await db
    .select()
    .from(modelImageJob)
    .where(eq(modelImageJob.id, jobId));
  if (
    job?.state !== 'delivered' ||
    job.contentType === null ||
    job.byteSize === null
  ) {
    return 'not_found';
  }
  let bytes: Uint8Array;
  try {
    bytes = await storage.get(objectKeyOf(job.id), job.byteSize);
  } catch {
    console.error(`image job: the image of ${job.id} could not be read`);
    return 'not_found';
  }
  if (createHash('sha256').update(bytes).digest('hex') !== job.imageSha256) {
    console.error(
      `image job: the image of ${job.id} does not match its digest`,
    );
    return 'not_found';
  }
  return { bytes, contentType: job.contentType };
}
