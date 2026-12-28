import type { Tx } from '@offscreen/db';
import type { Admission, ImageJobConsumer } from '@offscreen/image-jobs';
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
