import {
  liveTextsByDigest,
  prepareText,
  putTexts,
} from '@offscreen/text-versioning/store';
import type { Tx } from '@offscreen/db';
import type { BodyReadService } from '../bodies/body-read.service.js';
import type { PlannedBody } from './edit.types.js';

/** Writes the new bodies of an edition to the text store. */
export class BodyStoreService {
  constructor(private readonly bodies: Pick<BodyReadService, 'readBodies'>) {}

  /**
   * Stores each distinct new body as a text of the collection, reusing an identical live one,
   * and returns the stored-text id of every body by digest. The root lock is held. A body edited
   * from another is stored as a delta against it when the store's chain policy allows.
   */
  async storeBodies(
    tx: Tx,
    collectionId: string,
    planned: readonly PlannedBody[],
  ): Promise<Map<string, string>> {
    const distinct = [
      ...new Map(planned.map((b) => [b.body.sha256, b])).values(),
    ];
    const ids = await liveTextsByDigest(
      tx,
      collectionId,
      distinct.map(({ body }) => body.sha256),
    );
    const fresh = distinct.filter(({ body }) => !ids.has(body.sha256));
    const stored = await this.insertFresh(tx, collectionId, fresh);
    fresh.forEach(({ body }, index) => {
      const id = stored[index];
      if (id === undefined) {
        throw new Error('The store returned no id for a new body');
      }
      ids.set(body.sha256, id);
    });
    return ids;
  }

  private async insertFresh(
    tx: Tx,
    collectionId: string,
    fresh: readonly PlannedBody[],
  ) {
    const baseTexts = await this.bodies.readBodies(
      tx,
      collectionId,
      fresh.flatMap(({ baseTextId }) =>
        baseTextId === undefined ? [] : [baseTextId],
      ),
    );
    const prepared = await Promise.all(
      fresh.map(({ body, baseTextId }) => {
        const baseText =
          baseTextId === undefined ? undefined : baseTexts.get(baseTextId);
        return prepareText(
          body.text,
          baseTextId === undefined || baseText === undefined
            ? undefined
            : { id: baseTextId, text: baseText },
        );
      }),
    );
    const put = await putTexts(tx, collectionId, prepared);
    if (put.erased) {
      throw new Error('Collection content is erased');
    }
    return put.ids;
  }
}
