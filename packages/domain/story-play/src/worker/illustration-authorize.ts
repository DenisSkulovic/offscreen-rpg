// Authorizing an illustration's job: reserve, then authorize under the story's lock (SP-212).
import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ImageGenerator } from '@offscreen/images';
import { scopeErased } from '@offscreen/text-versioning/store';
import {
  authorizeAttempt,
  bindExecution,
  reserveAttempt,
} from '@offscreen/usage/composition';
import { mayPlay } from '../commands/story.js';
import { storyPassage } from '../db/tables/progression.js';
import { illustrationQuote } from '../illustration.js';
import {
  END,
  IllustrationUnacknowledged,
  SUBMIT,
  attemptKeyOf,
  attemptOf,
  executionOf,
  generatorOf,
  holdAndFail,
  inJob,
  type IllustrationActivityDeps,
  type IllustrationRow,
  type IllustrationStep,
} from './illustration-job.js';

/** Reasons Usage gives that a rerun can get past. */
const TRANSIENT = new Set(['busy', 'transaction_failed', 'live_busy']);

/** Why the job may not spend or send now, read under the story's lock; none when it may. */
export async function refusalOf(
  tx: Tx,
  row: IllustrationRow,
): Promise<string | undefined> {
  if (await scopeErased(tx, row.storyId)) {
    return 'story_erased';
  }
  if (!(await mayPlay(tx, { userId: row.actorId }, row.storyId))) {
    return 'not_allowed';
  }
  const [passage] = await tx
    .select({ number: storyPassage.number })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, row.storyId),
        eq(storyPassage.number, row.passageNumber),
      ),
    );
  return passage === undefined ? 'passage_missing' : undefined;
}

/** Reserves the quote under the job's own execution; a refusal fails the illustration with nothing held. */
async function reserve(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  generator: ImageGenerator | undefined,
): Promise<boolean> {
  return inJob(deps, row, 'the reservation', async (job) => {
    const execution = executionOf(row.id);
    const bound = await bindExecution(job.tx, job.fin, {
      operationId: row.operationId,
      execution,
    });
    if (bound.status !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.status}`);
    }
    if (generator === undefined) {
      await job.fail({ failure: 'no_generator' });
      return false;
    }
    const reserved = await reserveAttempt(job.tx, job.fin, {
      operationId: row.operationId,
      execution,
      attemptKey: attemptKeyOf(row.id),
      source: 'image',
      provider: generator.supplier,
      item: generator.model,
      amountMicrousd: illustrationQuote(generator),
    });
    if (reserved.status === 'reserved' || reserved.status === 'existing') {
      return true;
    }
    if (reserved.status === 'denied' && TRANSIENT.has(reserved.reason)) {
      throw new IllustrationUnacknowledged('the reservation');
    }
    await job.fail({ failure: 'not_reserved' });
    return false;
  });
}

/** SP-212: play authority, a live story and the passage are checked in the finance transaction that authorizes. */
async function authorize(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
): Promise<boolean> {
  return inJob(deps, row, 'the authorization', async (job) => {
    let refusal = await refusalOf(job.tx, row);
    if (refusal === undefined) {
      const granted = await authorizeAttempt(job.tx, job.fin, {
        attemptId,
        execution: executionOf(row.id),
      });
      if (granted.status === 'authorized') {
        return true;
      }
      if (granted.status === 'denied' && TRANSIENT.has(granted.reason)) {
        throw new IllustrationUnacknowledged('the authorization');
      }
      refusal = 'not_authorized';
    }
    await job.fail({
      failure: refusal,
      attempt: { id: attemptId, as: 'release' },
    });
    return false;
  });
}

/** Reserves, then authorizes under the story's lock; a refusal spends nothing. */
export async function authorizeStep(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<IllustrationStep> {
  if (row.state !== 'pending') {
    return END;
  }
  if (row.submission !== 'unsent') {
    return SUBMIT;
  }
  if (!(await reserve(deps, row, await generatorOf(deps, row)))) {
    return END;
  }
  const attempt = await attemptOf(deps.db, row);
  if (attempt?.state === 'authorized') {
    return SUBMIT;
  }
  if (attempt?.state !== 'reserved') {
    // Neither reserved nor authorized: not provable unsent, so the hold stays and the job fails.
    return holdAndFail(deps, row, 'no_attempt');
  }
  return (await authorize(deps, row, attempt.attemptId)) ? SUBMIT : END;
}
