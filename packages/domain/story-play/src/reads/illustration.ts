import { desc, and, eq } from 'drizzle-orm';
import type { Actor, StoryPlayConfig, Tx } from '../commands/shared.js';
import { mayPlay, storyMode } from '../commands/story.js';
import { storyIllustration } from '../db/tables/illustrations.js';
import { illustrationQuote } from '../illustration.js';
import type { Illustration } from '../schemas/responses.js';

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
