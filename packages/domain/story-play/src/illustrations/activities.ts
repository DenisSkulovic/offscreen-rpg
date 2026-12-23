// The illustration Activities: the image job's steps, composed with the story's hooks, with the
// Activity's cancellation signal supplied. The job's rules are model execution's (MEX-28 to
// MEX-50); this file holds none.
import { Context } from '@temporalio/activity';
import {
  createImageJobServices,
  type ImageJobEnd,
  type ImageJobStep,
} from '@offscreen/model-execution';
import type { Db } from '@offscreen/db';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import { illustrationHooks } from './hooks.js';

export interface IllustrationActivityDeps {
  readonly db: Db;
  /** Where Usage is reached: the composer gives the real one, a unit test its fake (USG-72). */
  readonly usage: StoryPlayConfig['usage'];
  readonly illustrations: NonNullable<StoryPlayConfig['illustrations']>;
  readonly clock: () => Date;
  /** Told when a story's view changed; a lost notice is only a refresh hint. */
  readonly notify?: (storyId: string) => void | Promise<void>;
}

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

export function createIllustrationActivities(
  deps: IllustrationActivityDeps,
): IllustrationActivities {
  const { submission, completion } = createImageJobServices({
    db: deps.db,
    usage: deps.usage,
    clock: deps.clock,
    generators: deps.illustrations.generators,
    storage: deps.illustrations.storage,
    consumer: illustrationHooks(deps),
  });
  return {
    imageJobAuthorize: ({ jobId }) => submission.authorize(jobId),
    imageJobSubmit: ({ jobId }) => submission.submit(jobId, signal()),
    imageJobStatus: ({ jobId }) => submission.status(jobId, signal()),
    imageJobCancel: ({ jobId }) => completion.cancel(jobId, signal()),
    imageJobFinish: ({ jobId, end }) => completion.finish(jobId, end, signal()),
  };
}
