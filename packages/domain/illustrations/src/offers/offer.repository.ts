import { and, asc, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { storyIllustrationOffer } from '../db/tables/illustration-offer.table.js';
import type { StoredOffer } from './offer.types.js';

/** The offers of passages. */
export class OfferRepository {
  constructor(private readonly db: Db) {}

  async insert(
    tx: Tx,
    offers: (typeof storyIllustrationOffer.$inferInsert)[],
  ): Promise<void> {
    await tx.insert(storyIllustrationOffer).values(offers);
  }

  /** The offers of a passage, by number. */
  async list(tx: Tx, storyId: string, passage: number): Promise<StoredOffer[]> {
    return await tx
      .select({
        number: storyIllustrationOffer.number,
        place: storyIllustrationOffer.place,
        shape: storyIllustrationOffer.shape,
        title: storyIllustrationOffer.title,
        description: storyIllustrationOffer.description,
        prompt: storyIllustrationOffer.prompt,
      })
      .from(storyIllustrationOffer)
      .where(
        and(
          eq(storyIllustrationOffer.storyId, storyId),
          eq(storyIllustrationOffer.passageNumber, passage),
        ),
      )
      .orderBy(asc(storyIllustrationOffer.number));
  }

  /** The prompt of an offer as committed, read outside any transaction of a caller. */
  async findPrompt(
    storyId: string,
    passage: number,
    number: number,
  ): Promise<string | undefined> {
    const [row] = await this.db
      .select({ prompt: storyIllustrationOffer.prompt })
      .from(storyIllustrationOffer)
      .where(
        and(
          eq(storyIllustrationOffer.storyId, storyId),
          eq(storyIllustrationOffer.passageNumber, passage),
          eq(storyIllustrationOffer.number, number),
        ),
      );
    return row?.prompt ?? undefined;
  }

  async deleteByStory(tx: Tx, storyId: string): Promise<void> {
    await tx
      .delete(storyIllustrationOffer)
      .where(eq(storyIllustrationOffer.storyId, storyId));
  }
}
