import { StoryCreationRefused } from '@offscreen/stories';
import {
  financeTransaction,
  type FinanceLock,
} from '@offscreen/usage/composition';
import {
  Refused,
  StoryPlayOutcomeUnknown,
  StoryPlayUnavailable,
  refuse,
  type Refusal,
  type StoryPlayConfig,
  type Tx,
} from './shared.js';

/** What a thrown creation refusal of Stories means to the caller (SP-12, SP-39, STY-5). */
export function creationRefusal(error: StoryCreationRefused): Refusal {
  const { outcome } = error;
  if (outcome.kind === 'copy-first') {
    return refuse('profile_unavailable');
  }
  if (outcome.kind === 'operation-conflict') {
    return refuse('start_conflict');
  }
  return outcome.subject?.kind === 'profile'
    ? refuse('profile_unavailable')
    : refuse('not_found');
}

function asRefusal(error: unknown): Refusal {
  if (error instanceof Refused) {
    return error.refusal;
  }
  if (error instanceof StoryCreationRefused) {
    return creationRefusal(error);
  }
  throw error;
}

/** Runs one command body in a finance transaction; a thrown refusal rolls it back and returns. */
export async function runFunded<T>(
  config: StoryPlayConfig,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T | Refusal> {
  let result;
  try {
    result = await financeTransaction(config.db, body);
  } catch (error) {
    return asRefusal(error);
  }
  switch (result.status) {
    case 'committed':
      return result.value;
    case 'commitUnknown':
      throw new StoryPlayOutcomeUnknown();
    case 'denied':
      throw new StoryPlayUnavailable(result.reason);
    case 'conflict':
      throw new StoryPlayUnavailable('conflict');
  }
}

/** The prepared start opens no Usage operation, so it needs no finance lock. */
export async function runPlain<T>(
  config: StoryPlayConfig,
  body: (tx: Tx) => Promise<T>,
): Promise<T | Refusal> {
  const phase = { finished: false };
  try {
    return await config.db.transaction(async (tx) => {
      const value = await body(tx);
      phase.finished = true;
      return value;
    });
  } catch (error) {
    if (phase.finished) {
      throw new StoryPlayOutcomeUnknown();
    }
    if (error instanceof Refused || error instanceof StoryCreationRefused) {
      return asRefusal(error);
    }
    // The transaction did not commit: the host answers unavailable, not a raw database error.
    throw new StoryPlayUnavailable('database', { cause: error });
  }
}

/** After commit: a lost start is left to recovery (SP-50); a lost notice is only a refresh hint. */
export async function afterCommit(
  config: StoryPlayConfig,
  storyId: string,
  attemptId?: string,
): Promise<void> {
  if (attemptId !== undefined) {
    try {
      await config.startAttempt(attemptId);
    } catch (error) {
      console.error(`story play: attempt ${attemptId} was not started`, error);
    }
  }
  try {
    await config.notify(storyId);
  } catch (error) {
    console.error(`story play: story ${storyId} was not announced`, error);
  }
}
