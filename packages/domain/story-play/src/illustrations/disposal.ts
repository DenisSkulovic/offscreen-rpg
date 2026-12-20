// Disposal of an erased illustration's stored image and provider job (SP-218, SP-222). Erasure and a
// late job queue it in their own transaction; the recovery pass works the queue until both are gone.
import { asc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { Mode, StoryPlayConfig } from '../commands/shared.js';
import { storyIllustrationDisposal } from '../db/tables/illustrations.js';
import { objectKeyOf } from './policy.js';

type Illustrations = NonNullable<StoryPlayConfig['illustrations']>;
type Disposal = typeof storyIllustrationDisposal.$inferSelect;

/**
 * Queues the stored image and provider job of an illustration that reached the provider (an image
 * is stored only for a job with a request id). The disposal holds no story, passage or text
 * (SP-222), and its id is the illustration's, so queuing twice is one disposal.
 */
export async function queueDisposal(
  tx: Tx,
  row: { id: string; requestId: string },
  mode: Mode,
): Promise<void> {
  await tx
    .insert(storyIllustrationDisposal)
    .values({ id: row.id, requestId: row.requestId, mode })
    .onConflictDoNothing();
}

/** Why a disposal is not finished, as a fixed label; `done` when the image is deleted and the provider confirmed. */
async function disposeOf(
  illustrations: Illustrations,
  row: Disposal,
  signal: AbortSignal,
): Promise<string> {
  try {
    await illustrations.storage.delete(objectKeyOf(row.id), signal);
  } catch {
    return 'storage_unavailable';
  }
  const generator = illustrations.generators[row.mode];
  if (generator === undefined) {
    return 'no_generator';
  }
  try {
    const { kind } = await generator.dispose(row.requestId, { signal });
    return kind === 'disposed' || kind === 'not_found' ? 'done' : kind;
  } catch {
    return 'provider_error';
  }
}

/**
 * SP-218: the disposals longest waiting since their last attempt first (since queueing for one never
 * attempted), up to `rows`, for at most `budgetMs`. Each attempt is recorded before it starts, so
 * one that keeps failing yields to the others on the next pass. Only the id and a fixed label are logged.
 */
export async function drainDisposals(
  db: Db,
  illustrations: Illustrations,
  limits: { readonly rows: number; readonly budgetMs: number },
  signal: AbortSignal,
): Promise<void> {
  const end = Date.now() + limits.budgetMs;
  const until = AbortSignal.any([signal, AbortSignal.timeout(limits.budgetMs)]);
  const queued = await db
    .select()
    .from(storyIllustrationDisposal)
    .orderBy(
      asc(
        sql`coalesce(${storyIllustrationDisposal.attemptedAt}, ${storyIllustrationDisposal.createdAt})`,
      ),
      asc(storyIllustrationDisposal.id),
    )
    .limit(limits.rows);
  for (const row of queued) {
    if (until.aborted || Date.now() >= end) {
      return;
    }
    await db
      .update(storyIllustrationDisposal)
      .set({ attemptedAt: sql`now()` })
      .where(eq(storyIllustrationDisposal.id, row.id));
    const outcome = await disposeOf(illustrations, row, until);
    if (outcome === 'done') {
      await db
        .delete(storyIllustrationDisposal)
        .where(eq(storyIllustrationDisposal.id, row.id));
    } else {
      console.error(
        `story play: illustration disposal ${row.id} is not finished: ${outcome}`,
      );
    }
  }
}
