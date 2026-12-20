// The illustration Activities (SP-212 to SP-214). Each is one transaction or one provider call,
// and the database says where a job is, so none of them repeats a send.
import { finishJob, statusOf } from './illustration-finish.js';
import {
  END,
  loadRow,
  type IllustrationActivityDeps,
  type IllustrationEnd,
  type IllustrationStatus,
  type IllustrationStep,
} from './illustration-job.js';
import { authorizeStep } from './illustration-authorize.js';
import { submitStep } from './illustration-send.js';

export interface IllustrationActivities {
  /** Reserves, then authorizes under the story's lock; a refusal spends nothing. */
  illustrationAuthorize(input: {
    illustrationId: string;
  }): Promise<IllustrationStep>;
  /** Submits the job at most once, ever. */
  illustrationSubmit(input: {
    illustrationId: string;
  }): Promise<IllustrationStep>;
  /** One status read of the job. */
  illustrationStatus(input: {
    illustrationId: string;
  }): Promise<IllustrationStatus>;
  /** Settles the job, then stores and publishes the image or fails the illustration. */
  illustrationFinish(input: {
    illustrationId: string;
    end: IllustrationEnd;
  }): Promise<void>;
}

export function createIllustrationActivities(
  deps: IllustrationActivityDeps,
): IllustrationActivities {
  const stepOf =
    (step: typeof authorizeStep) =>
    async ({ illustrationId }: { illustrationId: string }) => {
      const row = await loadRow(deps.db, illustrationId);
      return row === undefined ? END : step(deps, row);
    };
  return {
    illustrationAuthorize: stepOf(authorizeStep),
    illustrationSubmit: stepOf(submitStep),
    async illustrationStatus({ illustrationId }) {
      return statusOf(deps, await loadRow(deps.db, illustrationId));
    },
    async illustrationFinish({ illustrationId, end }) {
      const row = await loadRow(deps.db, illustrationId);
      if (row?.state === 'pending') {
        await finishJob(deps, row, end);
      }
    },
  };
}
