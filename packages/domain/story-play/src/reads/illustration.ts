import { createHash } from 'node:crypto';
import { desc, and, eq } from 'drizzle-orm';
import {
  refuse,
  type Actor,
  type Refusal,
  type StoryPlayConfig,
  type Tx,
} from '../commands/shared.js';
import { mayPlay, mayRead, storyMode } from '../commands/story.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { illustrationQuote } from '../illustration.js';
import type { Illustration } from '../schemas/responses.js';
import { requestIllustrationInputSchema } from '../schemas/shapes.js';
import { StoryErased, assertStoryLive } from '../text.js';

/**
 * SP-211: what a passage's illustration offers or shows to this actor; absent when the story's
 * mode has no generator, and nothing is offered to an actor who cannot play.
 */
export async function illustrationOf(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  at: { readonly storyId: string; readonly number: number },
): Promise<Illustration | undefined> {
  const { storyId, number: passage } = at;
  const generator =
    config.illustrations?.generators[await storyMode(tx, storyId)];
  if (generator === undefined) {
    return undefined;
  }
  const [row] = await tx
    .select()
    .from(storyIllustration)
    .where(
      and(
        eq(storyIllustration.storyId, storyId),
        eq(storyIllustration.passageNumber, passage),
      ),
    )
    .orderBy(desc(storyIllustration.createdAt))
    .limit(1);
  const progress = progressOf(row);
  if (progress !== undefined) {
    return progress;
  }
  if (!(await mayPlay(tx, actor, storyId))) {
    return undefined;
  }
  return {
    state: row === undefined ? 'none' : 'failed',
    maximum: String(illustrationQuote(generator)),
  };
}

/** A pending or shown illustration, which every reader sees. */
function progressOf(
  row: typeof storyIllustration.$inferSelect | undefined,
): Illustration | undefined {
  if (row?.state === 'pending') {
    return { state: 'pending' };
  }
  return row?.state === 'shown' && row.width !== null && row.height !== null
    ? { state: 'shown', width: row.width, height: row.height }
    : undefined;
}

const addressSchema = requestIllustrationInputSchema.pick({
  storyId: true,
  passage: true,
});

/** The stored image of a shown illustration. */
export interface IllustrationImage {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

/**
 * SP-215: the image of a shown illustration, for an actor who can read the story now. A missing,
 * erased or foreign story, a removed member, a pending or failed illustration, another passage's
 * illustration and bytes that are missing or do not match their digest all answer `not_found` (SP-99).
 */
export async function readIllustration(
  config: StoryPlayConfig,
  actor: Actor,
  input: unknown,
): Promise<IllustrationImage | Refusal> {
  const storage = config.illustrations?.storage;
  const address = addressSchema.safeParse(input);
  if (storage === undefined || !address.success) {
    return refuse('not_found');
  }
  const { storyId, passage } = address.data;
  const shown = await config.db.transaction(async (tx) => {
    if (!(await mayRead(tx, actor, storyId))) {
      return undefined;
    }
    try {
      await assertStoryLive(tx, storyId);
    } catch (error) {
      if (error instanceof StoryErased) {
        return undefined;
      }
      throw error;
    }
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
  });
  if (
    shown?.objectKey == null ||
    shown.contentType === null ||
    shown.byteSize === null
  ) {
    return refuse('not_found');
  }
  let bytes: Uint8Array;
  try {
    bytes = await storage.get(shown.objectKey, shown.byteSize);
  } catch (error) {
    console.error(
      `story play: the stored image of illustration ${shown.id} could not be read`,
      error,
    );
    return refuse('not_found');
  }
  if (createHash('sha256').update(bytes).digest('hex') !== shown.imageSha256) {
    console.error(
      `story play: the stored image of illustration ${shown.id} does not match its digest`,
    );
    return refuse('not_found');
  }
  return { bytes, contentType: shown.contentType };
}
