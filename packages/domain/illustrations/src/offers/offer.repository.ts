import { eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { storyIllustrationOffer } from '../db/tables/illustration-offer.table.js';

/** The offers of passages. */
export class OfferRepository {
  async insert(
    tx: Tx,
    offers: (typeof storyIllustrationOffer.$inferInsert)[],
  ): Promise<void> {
    await tx.insert(storyIllustrationOffer).values(offers);
  }

  async deleteByStory(tx: Tx, storyId: string): Promise<void> {
    await tx
      .delete(storyIllustrationOffer)
      .where(eq(storyIllustrationOffer.storyId, storyId));
  }
}
