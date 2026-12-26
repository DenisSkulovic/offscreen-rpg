// The illustration Activities: the image job's steps, with the Activity's cancellation signal
// supplied. The job's rules are model execution's (its set, Image jobs); this file holds none.
import { Context } from '@temporalio/activity';
import type {
  ImageJobEnd,
  ImageJobServices,
  ImageJobStep,
} from '@offscreen/model-execution';

interface Job {
  readonly jobId: string;
}

export interface IllustrationActivities {
  imageJobAuthorize(input: Job): Promise<ImageJobStep>;
  imageJobSubmit(input: Job): Promise<ImageJobStep>;
  imageJobStatus(input: Job): Promise<ImageJobStep>;
  imageJobCancel(input: Job): Promise<ImageJobStep>;
  imageJobFinish(input: Job & { end: ImageJobEnd }): Promise<void>;
}

const signal = (): AbortSignal => Context.current().cancellationSignal;

export function createIllustrationActivities({
  submission,
  completion,
}: ImageJobServices): IllustrationActivities {
  return {
    imageJobAuthorize: ({ jobId }) => submission.authorize(jobId),
    imageJobSubmit: ({ jobId }) => submission.submit(jobId, signal()),
    imageJobStatus: ({ jobId }) => submission.status(jobId, signal()),
    imageJobCancel: ({ jobId }) => completion.cancel(jobId, signal()),
    imageJobFinish: ({ jobId, end }) => completion.finish(jobId, end, signal()),
  };
}
