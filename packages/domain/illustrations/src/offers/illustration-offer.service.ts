import type { Tx } from '@offscreen/db';
import type { OfferRepository } from './offer.repository.js';
import { readOffers, SHAPE_SIZES } from './offer.rules.js';
import type { OfferedPicture, OfferShape, StoredOffer } from './offer.types.js';

/** What a passage offers to have drawn: read, saved with the passage, and erased with the story. */
export class IllustrationOfferService {
  constructor(
    private readonly offers: Pick<OfferRepository, keyof OfferRepository>,
  ) {}

  /** IL-22 to IL-25: reads what was given for a passage of so many paragraphs, and refuses nothing. */
  read(given: unknown, paragraphs: number): readonly OfferedPicture[] {
    return readOffers(given, paragraphs);
  }

  /** IL-26: a passage's offers, saved together in the caller's transaction, once. */
  async save(
    tx: Tx,
    at: { readonly storyId: string; readonly passage: number },
    offered: readonly OfferedPicture[],
  ): Promise<void> {
    if (offered.length === 0) {
      return;
    }
    const { storyId, passage } = at;
    await this.offers.insert(
      tx,
      offered.map((offer) => ({
        ...offer,
        storyId,
        passageNumber: passage,
      })),
    );
  }

  /** The offers that are stored for a passage, by number; none for a passage without offers. */
  async list(
    tx: Tx,
    at: { readonly storyId: string; readonly passage: number },
  ): Promise<readonly StoredOffer[]> {
    return await this.offers.list(tx, at.storyId, at.passage);
  }

  /** IL-32: what is to be drawn for an offer, as committed; none where nobody wrote it. */
  async findPrompt(at: {
    readonly storyId: string;
    readonly passage: number;
    readonly number: number;
  }): Promise<string | undefined> {
    return await this.offers.findPrompt(at.storyId, at.passage, at.number);
  }

  /** IL-27: the pixels that a picture of a shape is asked for. */
  sizeOf(shape: OfferShape): {
    readonly width: number;
    readonly height: number;
  } {
    return SHAPE_SIZES[shape];
  }

  /** IL-36: every offer of the story, once no illustration names one. */
  async eraseScope(tx: Tx, storyId: string): Promise<void> {
    await this.offers.deleteByStory(tx, storyId);
  }
}
