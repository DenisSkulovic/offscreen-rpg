import type { Tx } from '@offscreen/db';
import type { Admission } from '@offscreen/image-jobs';
import type { OfferShape } from '../offers/offer.types.js';
import type { OpenInput, RefusalCode } from '@offscreen/usage/composition';

/** Which passage of which story to illustrate, who pays for it. */
export interface IllustrationToOpen {
  readonly storyId: string;
  readonly passage: number;
  readonly actorId: string;
  readonly accountId: string;
  readonly mode: OpenInput['mode'];
}

/** Which offer of the passage to illustrate, and the latest attempt that the reader saw. */
export interface OfferedIllustrationToOpen extends IllustrationToOpen {
  readonly offer: number;
  readonly lastAttempt: string | null;
}

/**
 * The illustration that opening gives, or why there is none. A refusal is an answer: the
 * transaction is the caller's to roll back.
 */
export type IllustrationOpening =
  | {
      readonly illustrationId: string;
      readonly jobId: string;
      /** True when the passage already had a live illustration and nothing was opened. */
      readonly replayed: boolean;
    }
  | { readonly refused: 'no_generator' }
  /** There is no such offer, or nobody wrote what is to be drawn (IL-30). */
  | { readonly refused: 'not_found' }
  | { readonly refused: 'not_funded'; readonly code: RefusalCode };

/** A request for an offer can also be behind what has happened since (IL-29). */
export type OfferedIllustrationOpening =
  IllustrationOpening | { readonly refused: 'out_of_date' };

/** IL-33, IL-34, IL-39: an offered picture of a passage as it is read, without what is to be drawn. */
export type PassagePicture = {
  readonly number: number;
  /** The paragraph it stands behind, 0 before the text; absent: behind the text. */
  readonly place?: number;
  readonly shape: OfferShape;
  readonly title?: string;
  readonly description?: string;
  /** Whether a picture can be asked for now (IL-49). */
  readonly canAsk: boolean;
} & PictureState;

/** `attempt` is the latest one at the offer, which a new request names. */
export type PictureState =
  | { readonly state: 'offered' }
  | {
      readonly state: 'pending';
      readonly attempt: string;
      /** How long ago it was asked for, by the clock of the server. */
      readonly askedMsAgo: number;
    }
  | { readonly state: 'shown' | 'failed'; readonly attempt: string };

/** The stored image of a shown illustration. */
export interface IllustrationImage {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

/** A read of a shown illustration: its image, or that the copy the reader holds is still the one. */
export type IllustrationRead = { readonly digest: string } & (
  IllustrationImage | { readonly unchanged: true }
);

/** What the image job asks of the story whose passage is illustrated. */
export interface IllustratedStory {
  lock(tx: Tx, storyId: string): Promise<void>;
  admit(
    tx: Tx,
    of: {
      readonly storyId: string;
      readonly passage: number;
      readonly actorId: string;
    },
  ): Promise<Admission>;
  notify(storyId: string): Promise<void>;
}
