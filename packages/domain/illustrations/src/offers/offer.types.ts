import type { OFFER_SHAPES } from '../db/tables/illustration-offer.table.js';

export type OfferShape = (typeof OFFER_SHAPES)[number];

/** A picture that a passage offers, numbered among the offers of its passage (IL-22 to IL-25). */
export interface OfferedPicture {
  readonly number: number;
  /** The paragraph it stands behind; 0 is before the text. */
  readonly place: number;
  readonly shape: OfferShape;
  readonly title: string;
  /** What is to be seen, for whoever does not see it. */
  readonly description: string;
  /** What is to be drawn. */
  readonly prompt: string;
}

/** An offer as it is stored; one of a picture from before offers has its number only (IL-39). */
export interface StoredOffer {
  readonly number: number;
  readonly place: number | null;
  readonly shape: OfferShape | null;
  readonly title: string | null;
  readonly description: string | null;
  readonly prompt: string | null;
}
