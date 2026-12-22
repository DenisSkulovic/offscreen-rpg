// The job's steps as plain functions (MEX-30). Each is one transaction or one provider call, and
// the database says where a job is, so none of them repeats a send. The consumer's Workflow
// adapter calls them as Activities and supplies the cancellation signal; this package knows no
// Temporal.
import { authorizeStep } from './authorize.js';
import { finishJob } from './finish.js';
import { END, generatorOf, loadJob } from './job.js';
import { submitStep } from './send.js';
import { cancelJob, statusOf } from './status.js';
import { pollMsOf } from './policy.js';
import type { ImageJobDeps, ImageJobEnd, ImageJobStep } from './types.js';

export interface ImageJobSteps {
  /** Reserves, then authorizes under the consumer's lock; a refusal spends nothing. */
  authorize(jobId: string): Promise<ImageJobStep>;
  /** Submits the job at most once, ever. */
  submit(jobId: string, signal: AbortSignal): Promise<ImageJobStep>;
  /** One status read of the job: wait and read again, cancel it (its deadline passed) or finish it. */
  status(jobId: string, signal: AbortSignal): Promise<ImageJobStep>;
  /** Asks the provider to stop a job past its deadline (MEX-39); one attempt, whatever it answers. Then the job finishes as timed out. */
  cancel(jobId: string, signal: AbortSignal): Promise<ImageJobStep>;
  /** Settles the job, then stores and delivers the image or fails the job. */
  finish(jobId: string, end: ImageJobEnd, signal: AbortSignal): Promise<void>;
}

const HOOKS = ['lock', 'admit', 'prompt', 'finish', 'notify'] as const;

/** MEX-30: a composition without a hook fails here, not in the middle of a job (JavaScript callers included). */
function assertComposed(deps: ImageJobDeps): void {
  const generators: unknown = deps.generators;
  const storage: unknown = deps.storage;
  if (typeof generators !== 'object' || generators === null) {
    throw new TypeError('image job: there is no generator map');
  }
  if (typeof storage !== 'object' || storage === null) {
    throw new TypeError('image job: there is no object storage');
  }
  const consumer: object = deps.consumer;
  for (const hook of HOOKS) {
    if (typeof Reflect.get(consumer, hook) !== 'function') {
      throw new TypeError(`image job: the consumer has no ${hook} hook`);
    }
  }
}

export function createImageJob(deps: ImageJobDeps): ImageJobSteps {
  assertComposed(deps);
  return {
    async authorize(jobId) {
      const row = await loadJob(deps.db, jobId);
      return row === undefined ? END : authorizeStep(deps, row);
    },
    async submit(jobId, signal) {
      const row = await loadJob(deps.db, jobId);
      return row === undefined ? END : submitStep(deps, row, signal);
    },
    async status(jobId, signal) {
      const row = await loadJob(deps.db, jobId);
      const status = await statusOf(deps, row, signal);
      if (status.kind === 'waiting') {
        return {
          next: 'poll',
          pollMs: pollMsOf(row && generatorOf(deps, row)),
        };
      }
      return status.kind === 'timeout'
        ? { next: 'cancel' }
        : { next: 'finish', end: status };
    },
    async cancel(jobId, signal) {
      const row = await loadJob(deps.db, jobId);
      if (row?.state !== 'pending') {
        return END;
      }
      try {
        await cancelJob(deps, row, signal);
      } catch (error) {
        // One attempt: the job costs its quote whatever the provider answered (MEX-39).
        if (signal.aborted) {
          throw error;
        }
      }
      return { next: 'finish', end: { kind: 'timeout' } };
    },
    async finish(jobId, end, signal) {
      const row = await loadJob(deps.db, jobId);
      if (row?.state === 'pending') {
        await finishJob(deps, row, end, signal);
      }
    },
  };
}
