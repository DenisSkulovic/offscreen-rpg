import type { ImageGenerator } from '@offscreen/images';
import type { ImageJobRow, JobSize } from './image-job.types.js';

/** IMJ-86: the size of an image for which the consumer names none. */
const IMAGE_JOB_SIZE = { width: 1024, height: 768 } as const;

/** IMJ-87: how long one job may run, from its record. */
export const IMAGE_JOB_DEADLINE_MS = 10 * 60_000;

/** IMJ-89: how long a job's Usage operation and its consumer's Workflow may last: the job's deadline twice, so a late start still has its whole deadline. */
export const IMAGE_JOB_LIFETIME_MS = 2 * IMAGE_JOB_DEADLINE_MS;

/** IMJ-88: a job is sent only while at least this much of its deadline is left. */
export const IMAGE_JOB_SEND_MARGIN_MS = 2 * 60_000;

/** IMJ-90: the most of one recovery pass that disposal may take. */
export const DISPOSAL_BUDGET_MS = 30_000;

/** IMJ-98: the size a job keeps, or that of IMJ-86. */
export const toJobSize = ({
  requestedWidth: width,
  requestedHeight: height,
}: Pick<ImageJobRow, 'requestedWidth' | 'requestedHeight'>): JobSize =>
  width === null || height === null ? IMAGE_JOB_SIZE : { width, height };

/** The quote of one image of the size, in Microusd. It does not depend on the prompt. */
export function imageJobQuote(
  generator: ImageGenerator,
  size: JobSize = IMAGE_JOB_SIZE,
): bigint {
  return generator.prepare({ prompt: 'quote', ...size }).quoteMicrousd;
}

/** IMJ-3: the one allocation a job's Usage operation carries. */
export function imageJobAllocation(generator: ImageGenerator, size?: JobSize) {
  return {
    source: 'image',
    provider: generator.supplier,
    item: generator.model,
    maxMicrousd: imageJobQuote(generator, size),
  } as const;
}

/** The execution a job's operation is bound to. */
export const toJobExecution = (jobId: string): string => `image-job/${jobId}`;

/** A job's one Usage attempt key. */
export const toJobAttemptKey = (jobId: string): string => `image-job:${jobId}`;

/** Where a job's image is stored: one key per job, so a repeat finds its own bytes (IMJ-43). */
export const toImageObjectKey = (jobId: string): string =>
  `image-jobs/${jobId}`;

/** IMJ-87: a job's time runs from its record, so a restart never extends it. */
export const readDeadlineMs = (row: { readonly deadline: string }): number =>
  Date.parse(row.deadline);

/** How often a job is asked for its status. */
export const decidePollMs = (generator: ImageGenerator | undefined): number =>
  generator?.supplier === 'scripted' ? 250 : 5_000;
