import type { Tx } from '@offscreen/db';

/** Holds content of a story and erases it in the transaction of the story's end. */
export interface StoryContent {
  eraseScope(tx: Tx, storyId: string): Promise<void>;
}
