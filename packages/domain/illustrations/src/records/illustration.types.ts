import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/image-jobs';
import type { OfferShape } from '../offers/offer.types.js';
import type { toModelRoute } from '@offscreen/models/schemas';
import type { OpenInput, RefusalCode } from '@offscreen/usage/composition';

/** A mode's writer route, as far as a picture's description is paid on it. */
export type DescribingRoute = Parameters<typeof toModelRoute>[0] & {
  readonly capMicrousd: {
    readonly opening: string;
    readonly continuation: string;
    readonly illustration?: string | undefined;
  };
};

export type DescribingRoutes = Partial<
  Record<OpenInput['mode'], DescribingRoute | undefined>
>;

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
  /** By passage, for a passage that has offers (IL-37); by offer, one that cannot be drawn. */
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

/** A published passage as its picture's description is made from it. */
export interface Scene {
  readonly mode: OpenInput['mode'];
  readonly text: string;
  /** The Story Prompt the passage was written under. */
  readonly premise: string;
}

export interface SceneToDescribe extends Scene {
  readonly storyId: string;
  readonly passage: number;
  /** Whether the image job may still go on, asked where the call is paid for. */
  readonly admit: (tx: Tx) => Promise<boolean>;
}

/** The operation that pays for a description, and the latest time it can be used. */
export type DescriptionCall = Parameters<ImageJobConsumer['prompt']>[1];

/** What the image job has a passage's scene described by. */
export interface PassageDescriber {
  describe(
    scene: SceneToDescribe,
    call: DescriptionCall,
    signal: AbortSignal,
  ): Promise<string | undefined>;
}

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
  /** None when there is no text to describe. */
  readScene(storyId: string, passage: number): Promise<Scene | undefined>;
  notify(storyId: string): Promise<void>;
}
