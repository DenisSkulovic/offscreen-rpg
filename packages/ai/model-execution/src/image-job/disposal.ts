// Disposal of a job's stored image and provider job (MEX-47 to MEX-49). The consumer's erasure and a
// late job queue it in their own transaction; the consumer's recovery pass works the queue until
// both are gone.
import { asc, eq, sql, and, inArray, isNotNull } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type { ImageGenerator } from '@offscreen/images';
import type { ObjectStorage } from '@offscreen/object-storage';
import { modelImageJob, modelImageJobDisposal } from '../db/tables.js';
import { objectKeyOf } from './policy.js';

type Disposal = typeof modelImageJobDisposal.$inferSelect;

/** What the drain needs to reach the stored images and the providers. */
export interface DisposalDeps {
  readonly generators: Readonly<Partial<Record<string, ImageGenerator>>>;
  readonly storage: ObjectStorage;
}

/**
 * Queues the stored image and provider job of a job that reached the provider (an image is stored
 * only for a job with a request id). Queuing again is one disposal, and re-arms it: its last
 * attempt is cleared, so a late store is reached by the next drain (MEX-49).
 */
export async function queueDisposal(
  tx: Tx,
  job: { id: string; requestId: string; route: string },
): Promise<void> {
  await tx
    .insert(modelImageJobDisposal)
    .values(job)
    .onConflictDoUpdate({
      target: modelImageJobDisposal.id,
      set: { attemptedAt: null },
    });
}

/** MEX-47: queues the listed jobs that reached the provider, in the consumer's own transaction. */
export async function disposeImageJobs(
  tx: Tx,
  jobIds: readonly string[],
): Promise<void> {
  if (jobIds.length === 0) {
    return;
  }
  const reached = await tx
    .select({
      id: modelImageJob.id,
      requestId: modelImageJob.requestId,
      route: modelImageJob.route,
    })
    .from(modelImageJob)
    .where(
      and(
        inArray(modelImageJob.id, [...jobIds]),
        isNotNull(modelImageJob.requestId),
      ),
    );
  for (const { id, requestId, route } of reached) {
    if (requestId !== null) {
      await queueDisposal(tx, { id, requestId, route });
    }
  }
}

/** Clears the last attempt of a queued disposal; nothing when there is none (MEX-49). */
export async function rearmDisposal(db: Db, jobId: string): Promise<void> {
  await db
    .update(modelImageJobDisposal)
    .set({ attemptedAt: null })
    .where(eq(modelImageJobDisposal.id, jobId));
}

/** Why a disposal is not finished, as a fixed label; `done` when the image is deleted and the provider confirmed. */
async function disposeOf(
  deps: DisposalDeps,
  row: Disposal,
  signal: AbortSignal,
): Promise<string> {
  try {
    await deps.storage.delete(objectKeyOf(row.id), signal);
  } catch {
    return 'storage_unavailable';
  }
  const generator = deps.generators[row.route];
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
 * MEX-48: the disposals longest waiting since their last attempt first (since queueing for one
 * never attempted), up to `rows`, for at most `budgetMs`. Each attempt is recorded before it
 * starts, and an entry is removed only while that record is still its last attempt (MEX-49).
 * Only the id and a fixed label are logged.
 */
export async function drainImageDisposals(
  db: Db,
  deps: DisposalDeps,
  limits: { readonly rows: number; readonly budgetMs: number },
  signal: AbortSignal,
): Promise<void> {
  const end = Date.now() + limits.budgetMs;
  const until = AbortSignal.any([signal, AbortSignal.timeout(limits.budgetMs)]);
  const queued = await db
    .select()
    .from(modelImageJobDisposal)
    .orderBy(
      asc(
        sql`coalesce(${modelImageJobDisposal.attemptedAt}, ${modelImageJobDisposal.createdAt})`,
      ),
      asc(modelImageJobDisposal.id),
    )
    .limit(limits.rows);
  for (const row of queued) {
    if (until.aborted || Date.now() >= end) {
      return;
    }
    const [recorded] = await db
      .update(modelImageJobDisposal)
      .set({ attemptedAt: sql`clock_timestamp()` })
      .where(eq(modelImageJobDisposal.id, row.id))
      .returning({ attemptedAt: modelImageJobDisposal.attemptedAt });
    if (recorded?.attemptedAt == null) {
      continue;
    }
    const outcome = await disposeOf(deps, row, until);
    if (outcome === 'done') {
      await db
        .delete(modelImageJobDisposal)
        .where(
          and(
            eq(modelImageJobDisposal.id, row.id),
            eq(modelImageJobDisposal.attemptedAt, recorded.attemptedAt),
          ),
        );
    } else {
      console.error(
        `image job: disposal ${row.id} is not finished: ${outcome}`,
      );
    }
  }
}
