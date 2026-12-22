import { desc, and, eq } from 'drizzle-orm';
import { imageJobQuote, readJobImage } from '@offscreen/model-execution';
import { modelImageJob } from '@offscreen/model-execution/db';
import { scopeErased } from '@offscreen/text-versioning/store';
import { refuse } from '../refusal.mapper.js';
import type { Actor, Refusal } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import type { Tx } from '@offscreen/db';
import { mayPlay, mayRead, storyMode } from '../commands/story.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import type { Illustration } from '../schemas/responses.js';
import { requestIllustrationInputSchema } from '../schemas/shapes.js';

/**
 * SP-213: what a passage's illustration offers or shows to this actor; absent when the story's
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
    .select({
      state: storyIllustration.state,
      width: modelImageJob.width,
      height: modelImageJob.height,
    })
    .from(storyIllustration)
    .innerJoin(modelImageJob, eq(modelImageJob.id, storyIllustration.jobId))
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
    maximum: String(imageJobQuote(generator)),
  };
}

/** A pending or shown illustration, which every reader sees. */
function progressOf(
  row:
    { state: string; width: number | null; height: number | null } | undefined,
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
 * SP-217: the image of a shown illustration, for an actor who can read the story now. A missing,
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
    if (
      !(await mayRead(tx, actor, storyId)) ||
      (await scopeErased(tx, storyId))
    ) {
      return undefined;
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
  if (shown === undefined) {
    return refuse('not_found');
  }
  const image = await readJobImage(config.db, storage, shown.jobId);
  return image === 'not_found' ? refuse('not_found') : image;
}
