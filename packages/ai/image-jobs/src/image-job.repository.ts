import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelImageJob, modelImageJobDisposal } from './db/tables/index.js';
import type {
  ImageJobDisposalRow,
  ImageJobRow,
  JobEnding,
  StoredImage,
} from './image-job.types.js';

/** The job records and the queue of stored images and provider jobs to delete; a move names the state it leaves, so it moves a row or finds none. */
export class ImageJobRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  async find(
    jobId: string,
    db: Db | Tx = this.db,
  ): Promise<ImageJobRow | undefined> {
    const [row] = await db
      .select()
      .from(modelImageJob)
      .where(eq(modelImageJob.id, jobId));
    return row;
  }

  async insert(tx: Tx, job: typeof modelImageJob.$inferInsert): Promise<void> {
    await tx.insert(modelImageJob).values(job);
  }

  listPending(
    consumer: string,
    limit: number,
  ): Promise<{ jobId: string; subject: string }[]> {
    return this.db
      .select({ jobId: modelImageJob.id, subject: modelImageJob.subject })
      .from(modelImageJob)
      .where(
        and(
          eq(modelImageJob.consumer, consumer),
          eq(modelImageJob.state, 'pending'),
        ),
      )
      .orderBy(asc(modelImageJob.createdAt))
      .limit(limit);
  }

  /** The listed jobs that have a provider request id. */
  findReached(tx: Tx, jobIds: readonly string[]): Promise<{ id: string }[]> {
    return tx
      .select({ id: modelImageJob.id })
      .from(modelImageJob)
      .where(
        and(
          inArray(modelImageJob.id, [...jobIds]),
          isNotNull(modelImageJob.requestId),
        ),
      );
  }

  /** Only a pending job nobody sent before becomes `sending`. */
  async markSending(tx: Tx, jobId: string): Promise<boolean> {
    const moved = await tx
      .update(modelImageJob)
      .set({ submission: 'sending', updatedAt: this.now() })
      .where(
        and(
          eq(modelImageJob.id, jobId),
          eq(modelImageJob.state, 'pending'),
          eq(modelImageJob.submission, 'unsent'),
        ),
      )
      .returning({ id: modelImageJob.id });
    return moved.length > 0;
  }

  async markAccepted(jobId: string, requestId: string): Promise<boolean> {
    const moved = await this.db
      .update(modelImageJob)
      .set({ submission: 'accepted', requestId, updatedAt: this.now() })
      .where(
        and(eq(modelImageJob.id, jobId), eq(modelImageJob.state, 'pending')),
      )
      .returning({ id: modelImageJob.id });
    return moved.length > 0;
  }

  /** The request id of a job that ended meanwhile, kept when it holds none. */
  async recordLateRequestId(
    tx: Tx,
    jobId: string,
    requestId: string,
  ): Promise<void> {
    await tx
      .update(modelImageJob)
      .set({ requestId, updatedAt: this.now() })
      .where(and(eq(modelImageJob.id, jobId), isNull(modelImageJob.requestId)));
  }

  async markDelivered(
    tx: Tx,
    jobId: string,
    stored: StoredImage,
  ): Promise<boolean> {
    const moved = await tx
      .update(modelImageJob)
      .set({ state: 'delivered', ...stored, updatedAt: this.now() })
      .where(
        and(eq(modelImageJob.id, jobId), eq(modelImageJob.state, 'pending')),
      )
      .returning({ id: modelImageJob.id });
    return moved.length > 0;
  }

  async markFailed(
    tx: Tx,
    jobId: string,
    { failure, submission, requestId }: Omit<JobEnding, 'attempt'>,
  ): Promise<boolean> {
    const moved = await tx
      .update(modelImageJob)
      .set({
        state: 'failed',
        failure,
        ...(submission !== undefined && { submission }),
        ...(requestId !== undefined && { requestId }),
        updatedAt: this.now(),
      })
      .where(
        and(eq(modelImageJob.id, jobId), eq(modelImageJob.state, 'pending')),
      )
      .returning({ id: modelImageJob.id });
    return moved.length > 0;
  }

  /**
   * Queues a job that reached the provider (an image is stored only for a job with a request id).
   * Queuing again is one disposal, and re-arms it: its last attempt is cleared, so a late store is
   * reached by the next drain (IMJ-62).
   */
  async queueDisposal(tx: Tx, jobId: string): Promise<void> {
    await tx
      .insert(modelImageJobDisposal)
      .values({ id: jobId })
      .onConflictDoUpdate({
        target: modelImageJobDisposal.id,
        set: { attemptedAt: null },
      });
  }

  /** Clears the last attempt of a queued disposal; nothing when there is none (IMJ-62). */
  async rearmDisposal(jobId: string): Promise<void> {
    await this.db
      .update(modelImageJobDisposal)
      .set({ attemptedAt: null })
      .where(eq(modelImageJobDisposal.id, jobId));
  }

  /** The longest waiting since their last attempt first, since queueing for one never attempted. */
  listWaitingDisposals(limit: number): Promise<ImageJobDisposalRow[]> {
    return this.db
      .select({
        id: modelImageJobDisposal.id,
        requestId: modelImageJob.requestId,
        route: modelImageJob.route,
      })
      .from(modelImageJobDisposal)
      .innerJoin(modelImageJob, eq(modelImageJob.id, modelImageJobDisposal.id))
      .orderBy(
        asc(
          sql`coalesce(${modelImageJobDisposal.attemptedAt}, ${modelImageJobDisposal.createdAt})`,
        ),
        asc(modelImageJobDisposal.id),
      )
      .limit(limit);
  }

  /** The recorded time of the attempt that starts now; none when the entry is gone. */
  async recordDisposalAttempt(jobId: string): Promise<string | undefined> {
    const [recorded] = await this.db
      .update(modelImageJobDisposal)
      .set({ attemptedAt: sql`clock_timestamp()` })
      .where(eq(modelImageJobDisposal.id, jobId))
      .returning({ attemptedAt: modelImageJobDisposal.attemptedAt });
    return recorded?.attemptedAt ?? undefined;
  }

  /** Removes the entry only while that attempt is still its last (IMJ-63). */
  async removeDisposal(jobId: string, attemptedAt: string): Promise<void> {
    await this.db
      .delete(modelImageJobDisposal)
      .where(
        and(
          eq(modelImageJobDisposal.id, jobId),
          eq(modelImageJobDisposal.attemptedAt, attemptedAt),
        ),
      );
  }

  private now(): string {
    return this.clock().toISOString();
  }
}
