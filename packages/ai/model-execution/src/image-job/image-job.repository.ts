import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelImageJob } from '../db/index.js';
import type { ImageJobRow, JobEnding, StoredImage } from './image-job.types.js';

/** The job records; a move names the state it leaves, so it moves a row or finds none. */
export class ImageJobRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  async find(jobId: string): Promise<ImageJobRow | undefined> {
    const [row] = await this.db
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
  findReached(
    tx: Tx,
    jobIds: readonly string[],
  ): Promise<{ id: string; requestId: string | null; route: string }[]> {
    return tx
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

  private now(): string {
    return this.clock().toISOString();
  }
}
