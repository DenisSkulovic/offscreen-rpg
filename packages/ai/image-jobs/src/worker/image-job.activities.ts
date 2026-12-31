// The image job's Activities: its steps, with the Activity's cancellation signal supplied
// (IMJ-69). The job's rules are its services'; this file holds none.
import { ApplicationFailure, Context } from '@temporalio/activity';
import type { ImageJobServices } from '../image-jobs.module.js';
import type {
  ImageJobEnd,
  ImageJobNotReady,
  ImageJobOrder,
} from '../image-job.types.js';

interface Job {
  readonly jobId: string;
}

export interface ImageJobActivities {
  imageJobOrder(input: Job): Promise<ImageJobOrder>;
  imageJobWait(input: Job): Promise<ImageJobEnd>;
  imageJobFinish(input: Job & { end: ImageJobEnd }): Promise<void>;
}

const signal = (): AbortSignal => Context.current().cancellationSignal;

export function createImageJobActivities({
  submission,
  completion,
}: {
  readonly submission: Pick<ImageJobServices['submission'], 'order' | 'wait'>;
  readonly completion: Pick<ImageJobServices['completion'], 'finish'>;
}): ImageJobActivities {
  /** An answer that is not there yet is Temporal's to ask for again, after the step's pause. */
  const ready = <Answer extends { readonly kind: string }>(
    answer: Answer | ImageJobNotReady,
  ): Answer => {
    if ('pollMs' in answer) {
      throw ApplicationFailure.create({
        message: 'the image job is not ready',
        type: 'ImageJobNotReady',
        category: 'BENIGN',
        nextRetryDelay: answer.pollMs,
      });
    }
    return answer;
  };
  return {
    imageJobOrder: ({ jobId }) => submission.order(jobId, signal()),
    imageJobWait: async ({ jobId }) =>
      ready<ImageJobEnd>(await submission.wait(jobId, signal())),
    imageJobFinish: async ({ jobId, end }) => {
      ready(await completion.finish(jobId, end, signal()));
    },
  };
}
