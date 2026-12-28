import type { Tx } from '@offscreen/db';

/** The published passage an illustration is of. Not built. */
export class IllustrationPassageRepository {
  findPassageTextId(
    _tx: Tx,
    _storyId: string,
    _passage: number,
  ): Promise<string | undefined> {
    throw new Error('not built');
  }
}
