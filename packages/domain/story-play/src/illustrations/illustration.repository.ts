import { and, desc, eq, ne } from 'drizzle-orm';
import type { Db, Executor, Tx } from '@offscreen/db';
import { modelImageJob } from '@offscreen/model-execution/db';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import { storyIllustration } from '../db/tables/illustration.table.js';
import { storyPassage, storySetting } from '../db/tables/progression.table.js';
import type { Mode } from '../story/story-play.types.js';

const ofPassage = (storyId: string, passage: number) =>
  and(eq(storyPassage.storyId, storyId), eq(storyPassage.number, passage));

/** An illustration record, the published passage it illustrates and the story's mode. */
export class IllustrationRepository {
  constructor(
    private readonly db: Db,
    private readonly clock: () => Date,
    private readonly texts: Pick<
      TextStoreService,
      'isScopeErased' | 'readTexts'
    >,
  ) {}

  now(): Date {
    return this.clock();
  }

  async isErased(tx: Tx, storyId: string): Promise<boolean> {
    return await this.texts.isScopeErased(tx, storyId);
  }

  async isPublished(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<boolean> {
    const [row] = await tx
      .select({ number: storyPassage.number })
      .from(storyPassage)
      .where(ofPassage(storyId, passage));
    return row !== undefined;
  }

  /** The text of a published passage; none when it is missing, erased or corrupt. */
  async readPassageText(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<string | undefined> {
    const [row] = await tx
      .select({ textId: storyPassage.textId })
      .from(storyPassage)
      .where(ofPassage(storyId, passage));
    if (row === undefined) {
      return undefined;
    }
    const [found] = await this.texts.readTexts(tx, storyId, [row.textId]);
    return found?.state === 'present' ? found.text : undefined;
  }

  /** The mode of a story that was started; one without a setting is a defect. */
  async readMode(tx: Executor, storyId: string): Promise<Mode> {
    const [row] = await tx
      .select({ mode: storySetting.mode, inspect: storySetting.inspect })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    if (row === undefined) {
      throw new Error(`story ${storyId} has no setting`);
    }
    return row.mode === 'live' ? 'live' : 'scripted';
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

  async findShown(tx: Tx, storyId: string, passage: number) {
    const [row] = await tx
      .select()
      .from(storyIllustration)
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
