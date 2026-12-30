import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
} from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelImageJob } from '@offscreen/image-jobs/db';
import { storyIllustrationOffer } from '../db/tables/illustration-offer.table.js';
import { storyIllustration } from '../db/tables/illustration.table.js';

/** The illustration records. */
export class IllustrationRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
  ) {}

  now(): Date {
    return this.clock();
  }

  async find(tx: Tx, illustrationId: string) {
    const [row] = await tx
      .select()
      .from(storyIllustration)
      .where(eq(storyIllustration.id, illustrationId));
    return row;
  }

  /** The record as committed, read outside any transaction of a caller. */
  async findCommitted(illustrationId: string) {
    const [row] = await this.db
      .select()
      .from(storyIllustration)
      .where(eq(storyIllustration.id, illustrationId));
    return row;
  }

  /** The passage's pending or shown illustration; a failed one does not hold the passage (IL-1). */
  async findLive(tx: Tx, storyId: string, passage: number) {
    const [row] = await tx
      .select({ id: storyIllustration.id, jobId: storyIllustration.jobId })
      .from(storyIllustration)
      .where(
        and(
          eq(storyIllustration.storyId, storyId),
          eq(storyIllustration.passageNumber, passage),
          ne(storyIllustration.state, 'failed'),
        ),
      );
    return row;
  }

  /**
   * The shown illustration of an offer, or without one that by passage: its job, and the recorded
   * digest of the job's image.
   */
  async findShown(tx: Tx, storyId: string, passage: number, offer?: number) {
    const [row] = await tx
      .select({
        jobId: storyIllustration.jobId,
        digest: modelImageJob.imageSha256,
      })
      .from(storyIllustration)
      .innerJoin(modelImageJob, eq(modelImageJob.id, storyIllustration.jobId))
      .where(
        and(
          eq(storyIllustration.storyId, storyId),
          eq(storyIllustration.passageNumber, passage),
          offer === undefined
            ? isNull(storyIllustration.offerNumber)
            : eq(storyIllustration.offerNumber, offer),
          eq(storyIllustration.state, 'shown'),
        ),
      );
    return row;
  }

  /** The passage's newest illustration with the size of its job's image. */
  async findLatest(tx: Tx, storyId: string, passage: number) {
    const [row] = await tx
      .select({
        state: storyIllustration.state,
        width: modelImageJob.width,
        height: modelImageJob.height,
      })
      .from(storyIllustration)
      .innerJoin(modelImageJob, eq(modelImageJob.id, storyIllustration.jobId))
      .where(
        and(
          eq(storyIllustration.storyId, storyId),
          eq(storyIllustration.passageNumber, passage),
        ),
      )
      .orderBy(desc(storyIllustration.createdAt))
      .limit(1);
    return row;
  }

  /** The newest illustration of each offer of a passage that has one. */
  async findAttempts(tx: Tx, storyId: string, passage: number) {
    const rows = await tx
      .selectDistinctOn([storyIllustration.offerNumber], {
        offer: storyIllustration.offerNumber,
        id: storyIllustration.id,
        jobId: storyIllustration.jobId,
        state: storyIllustration.state,
        createdAt: storyIllustration.createdAt,
      })
      .from(storyIllustration)
      .where(
        and(
          eq(storyIllustration.storyId, storyId),
          eq(storyIllustration.passageNumber, passage),
          isNotNull(storyIllustration.offerNumber),
        ),
      )
      .orderBy(
        storyIllustration.offerNumber,
        desc(storyIllustration.createdAt),
      );
    // The condition above leaves no record without a number.
    return rows.map((row) => ({ ...row, offer: Number(row.offer) }));
  }

  /** How many shown illustrations each of the passages with offers has, in one read. */
  async countShown(tx: Tx, storyId: string, passages: readonly number[]) {
    return await tx
      .select({
        passage: storyIllustrationOffer.passageNumber,
        shown: count(storyIllustration.id),
      })
      .from(storyIllustrationOffer)
      .leftJoin(
        storyIllustration,
        and(
          eq(storyIllustration.storyId, storyIllustrationOffer.storyId),
          eq(
            storyIllustration.passageNumber,
            storyIllustrationOffer.passageNumber,
          ),
          eq(storyIllustration.offerNumber, storyIllustrationOffer.number),
          eq(storyIllustration.state, 'shown'),
        ),
      )
      .where(
        and(
          eq(storyIllustrationOffer.storyId, storyId),
          inArray(storyIllustrationOffer.passageNumber, [...passages]),
        ),
      )
      .groupBy(storyIllustrationOffer.passageNumber);
  }

  async insert(
    tx: Tx,
    record: typeof storyIllustration.$inferInsert,
  ): Promise<void> {
    await tx.insert(storyIllustration).values(record);
  }

  /** Only a pending illustration ends. */
  async finish(
    tx: Tx,
    illustrationId: string,
    ended: { state: 'shown' | 'failed'; failure: string | null },
  ): Promise<void> {
    await tx
      .update(storyIllustration)
      .set({ ...ended, updatedAt: this.clock().toISOString() })
      .where(
        and(
          eq(storyIllustration.id, illustrationId),
          eq(storyIllustration.state, 'pending'),
        ),
      );
  }

  /** Deletes the story's records and answers the image jobs they named. */
  async deleteByStory(tx: Tx, storyId: string): Promise<string[]> {
    const deleted = await tx
      .delete(storyIllustration)
      .where(eq(storyIllustration.storyId, storyId))
      .returning({ jobId: storyIllustration.jobId });
    return deleted.map(({ jobId }) => jobId);
  }
}
