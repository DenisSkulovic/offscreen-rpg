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
