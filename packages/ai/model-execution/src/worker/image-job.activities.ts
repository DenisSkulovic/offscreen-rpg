// The image job's Activities: its steps, with the Activity's cancellation signal supplied
// (MEX-200). The job's rules are its services'; this file holds none.
import { Context } from '@temporalio/activity';
import type { ImageJobServices } from '../model-execution.module.js';
import type { ImageJobEnd, ImageJobStep } from '../images/image-job.types.js';

interface Job {
  readonly jobId: string;
}

export interface ImageJobActivities {
  imageJobAuthorize(input: Job): Promise<ImageJobStep>;
  imageJobSubmit(input: Job): Promise<ImageJobStep>;
  imageJobStatus(input: Job): Promise<ImageJobStep>;
  imageJobCancel(input: Job): Promise<ImageJobStep>;
  imageJobFinish(input: Job & { end: ImageJobEnd }): Promise<void>;
}

const signal = (): AbortSignal => Context.current().cancellationSignal;

export function createImageJobActivities({
  submission,
  completion,
}: {
  readonly submission: Pick<
    ImageJobServices['submission'],
    'authorize' | 'submit' | 'status'
  >;
  readonly completion: Pick<
    ImageJobServices['completion'],
    'cancel' | 'finish'
  >;
}): ImageJobActivities {
  return {
    imageJobAuthorize: ({ jobId }) => submission.authorize(jobId),
    imageJobSubmit: ({ jobId }) => submission.submit(jobId, signal()),
    imageJobStatus: ({ jobId }) => submission.status(jobId, signal()),
    imageJobCancel: ({ jobId }) => completion.cancel(jobId, signal()),
    imageJobFinish: ({ jobId, end }) => completion.finish(jobId, end, signal()),
  };
}
