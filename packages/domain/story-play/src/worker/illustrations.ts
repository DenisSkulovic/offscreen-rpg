// The illustration Activities (SP-212 to SP-214). Each is one transaction or one provider call,
// and the database says where a job is, so none of them repeats a send.
import { reserve, authorize } from './illustration-authorize.js';
import { createIllustrationFinish } from './illustration-finish.js';
import {
  END,
  announce,
  attemptOf,
  loadRow,
  type IllustrationActivityDeps,
  type IllustrationEnd,
  type IllustrationRow,
  type IllustrationStatus,
  type IllustrationStep,
} from './illustration-job.js';
import { holdAndFail, pollStep, submit } from './illustration-submit.js';
import { statusOf } from './illustration-result.js';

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

/** A pending job that is not yet sent, or the step a recorded submission leads to. */
async function recorded(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep | undefined> {
  if (row.state !== 'pending') {
    return END;
  }
  if (row.submission === 'accepted') {
    return pollStep(deps, row);
  }
  return row.submission === 'unsent' ? undefined : holdAndFail(deps, row);
}

async function authorizeStep(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  if ((await reserve(deps, row)) === 'failed') {
    await announce(deps, row.storyId);
    return END;
  }
  const attempt = await attemptOf(deps.db, row);
  if (attempt?.state === 'authorized') {
    return { next: 'submit' };
  }
  if (attempt?.state !== 'reserved') {
    // Neither reserved nor authorized: not provable unsent, so the hold stays and the job fails.
    return holdAndFail(deps, row, 'no_attempt');
  }
  if ((await authorize(deps, row, attempt.attemptId)) === 'refused') {
    await announce(deps, row.storyId);
    return END;
  }
  return { next: 'submit' };
}

export function createIllustrationActivities(
  deps: IllustrationActivityDeps,
): IllustrationActivities {
  return {
    async illustrationAuthorize({ illustrationId }) {
      const row = await loadRow(deps.db, illustrationId);
      return row === undefined
        ? END
        : ((await recorded(deps, row)) ?? authorizeStep(deps, row));
    },
    async illustrationSubmit({ illustrationId }) {
      const row = await loadRow(deps.db, illustrationId);
      return row === undefined
        ? END
        : ((await recorded(deps, row)) ?? submit(deps, row));
    },
    async illustrationStatus({ illustrationId }) {
      return statusOf(deps, await loadRow(deps.db, illustrationId));
    },
    ...createIllustrationFinish(deps),
  };
}
