// Declared for its specification tests; nothing is built.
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

const notBuilt = (): Promise<never> => Promise.reject(new Error('not built'));

export function createImageJobActivities(_imageJobs: {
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
    imageJobAuthorize: notBuilt,
    imageJobSubmit: notBuilt,
    imageJobStatus: notBuilt,
    imageJobCancel: notBuilt,
    imageJobFinish: notBuilt,
  };
}
