import type { Tx } from '@offscreen/db';
import type { Admission } from '@offscreen/image-jobs';
import type { OpenInput, RefusalCode } from '@offscreen/usage/composition';

/** Which passage of which story to illustrate, who pays for it, and the price that was seen. */
export interface IllustrationToOpen {
  readonly storyId: string;
  readonly passage: number;
  readonly actorId: string;
  readonly accountId: string;
  readonly mode: OpenInput['mode'];
  readonly maximum: string;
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
  | { readonly refused: 'maximum_changed'; readonly maximum: string }
  | { readonly refused: 'not_funded'; readonly code: RefusalCode };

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
  readPassageText(
    tx: Tx,
    storyId: string,
    passage: number,
  ): Promise<string | undefined>;
  notify(storyId: string): Promise<void>;
}
