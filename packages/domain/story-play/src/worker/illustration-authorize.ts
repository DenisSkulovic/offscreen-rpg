// Authorizing an illustration's job: reserve, then authorize under the story's lock (SP-212).
import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { lockStoryRoot } from '@offscreen/stories';
import {
  authorizeAttempt,
  bindExecution,
  financeTransaction,
  releaseAttempt,
  reserveAttempt,
} from '@offscreen/usage/composition';
import { mayPlay } from '../commands/story.js';
import { storyPassage } from '../db/tables/progression.js';
import { illustrationQuote } from '../illustration.js';
import { StoryErased, assertStoryLive } from '../text.js';
import {
  IllustrationUnacknowledged,
  attemptKeyOf,
  committed,
  executionOf,
  failIn,
  generatorOf,
  type IllustrationActivityDeps,
  type IllustrationRow,
} from './illustration-job.js';

const TRANSIENT = new Set(['busy', 'transaction_failed', 'live_busy']);

/** Reserves the quote under the job's own execution; a refusal fails the illustration with nothing held. */
export async function reserve(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
): Promise<'reserved' | 'failed'> {
  const generator = await generatorOf(deps, row);
  return committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      const run = { tx, fin, deps };
      const execution = executionOf(row.id);
      const bound = await bindExecution(tx, fin, {
        operationId: row.operationId,
        execution,
      });
      if (bound.status !== 'bound') {
        throw new Error(`the operation was not bound: ${bound.status}`);
      }
      if (generator === undefined) {
        await failIn(run, row, 'no_generator');
        return 'failed' as const;
      }
      const reserved = await reserveAttempt(tx, fin, {
        operationId: row.operationId,
        execution,
        attemptKey: attemptKeyOf(row.id),
        source: 'image',
        provider: generator.supplier,
        item: generator.model,
        amountMicrousd: illustrationQuote(generator),
      });
      if (reserved.status === 'reserved' || reserved.status === 'existing') {
        return 'reserved' as const;
      }
      if (reserved.status === 'denied' && TRANSIENT.has(reserved.reason)) {
        throw new IllustrationUnacknowledged('the reservation');
      }
      await failIn(run, row, 'not_reserved');
      return 'failed' as const;
    }),
    'the reservation',
  );
}

/** Why the job may not spend or send now, read under the story's lock; none when it may. */
export async function refusalOf(
  tx: Tx,
  row: IllustrationRow,
): Promise<string | undefined> {
  try {
    await assertStoryLive(tx, row.storyId);
  } catch (error) {
    if (error instanceof StoryErased) {
      return 'story_erased';
    }
    throw error;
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

/** SP-212: play authority, a live story and the passage are checked in the finance transaction that authorizes. */
export async function authorize(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  attemptId: string,
): Promise<'authorized' | 'refused'> {
  return committed(
    await financeTransaction(deps.db, async (tx, fin) => {
      await lockStoryRoot(tx, row.storyId);
      const run = { tx, fin, deps };
      const execution = executionOf(row.id);
      let refusal = await refusalOf(tx, row);
      if (refusal === undefined) {
        const granted = await authorizeAttempt(tx, fin, {
          attemptId,
          execution,
        });
        if (granted.status === 'authorized') {
          return 'authorized' as const;
        }
        if (granted.status === 'denied' && TRANSIENT.has(granted.reason)) {
          throw new IllustrationUnacknowledged('the authorization');
        }
        refusal = 'not_authorized';
      }
      const released = await releaseAttempt(tx, fin, { attemptId, execution });
      if (released.status !== 'released') {
        throw new Error(`the release was refused: ${released.status}`);
      }
      await failIn(run, row, refusal);
      return 'refused' as const;
    }),
    'the authorization',
  );
}
