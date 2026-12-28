import { and, desc, eq, ne } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelImageJob } from '@offscreen/image-jobs/db';
import { storyIllustration } from '../../db/tables/illustration.table.js';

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

  /** The story an illustration belongs to, as committed. */
  async findStoryId(illustrationId: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ storyId: storyIllustration.storyId })
      .from(storyIllustration)
      .where(eq(storyIllustration.id, illustrationId));
    return row?.storyId;
  }

  /** The passage's pending or shown illustration; a failed one does not hold the passage (SP-210). */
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

  /** The passage's shown illustration: its job, and the recorded digest of the job's image. */
  async findShown(tx: Tx, storyId: string, passage: number) {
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
