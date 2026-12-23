import { and, asc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelImageJobDisposal } from '../db/index.js';
import type { ImageJobDisposalRow } from './image-job.types.js';

/** The queue of stored images and provider jobs to delete. */
export class ImageJobDisposalRepository {
  constructor(private readonly db: Db) {}

  /**
   * Queues a job that reached the provider (an image is stored only for a job with a request id).
   * Queuing again is one disposal, and re-arms it: its last attempt is cleared, so a late store is
   * reached by the next drain (MEX-49).
   */
  async queue(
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

  /** Clears the last attempt of a queued disposal; nothing when there is none (MEX-49). */
  async rearm(jobId: string): Promise<void> {
    await this.db
      .update(modelImageJobDisposal)
      .set({ attemptedAt: null })
      .where(eq(modelImageJobDisposal.id, jobId));
  }

  /** The longest waiting since their last attempt first, since queueing for one never attempted. */
  listWaiting(limit: number): Promise<ImageJobDisposalRow[]> {
    return this.db
      .select()
      .from(modelImageJobDisposal)
      .orderBy(
        asc(
          sql`coalesce(${modelImageJobDisposal.attemptedAt}, ${modelImageJobDisposal.createdAt})`,
        ),
        asc(modelImageJobDisposal.id),
      )
      .limit(limit);
  }

  /** The recorded time of the attempt that starts now; none when the entry is gone. */
  async recordAttempt(jobId: string): Promise<string | undefined> {
    const [recorded] = await this.db
      .update(modelImageJobDisposal)
      .set({ attemptedAt: sql`clock_timestamp()` })
      .where(eq(modelImageJobDisposal.id, jobId))
      .returning({ attemptedAt: modelImageJobDisposal.attemptedAt });
    return recorded?.attemptedAt ?? undefined;
  }

  /** Removes the entry only while that attempt is still its last (MEX-49). */
  async remove(jobId: string, attemptedAt: string): Promise<void> {
    await this.db
      .delete(modelImageJobDisposal)
      .where(
        and(
          eq(modelImageJobDisposal.id, jobId),
          eq(modelImageJobDisposal.attemptedAt, attemptedAt),
        ),
      );
  }
}
