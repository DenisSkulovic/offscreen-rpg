import {
  liveTextsByDigest,
  prepareText,
  putTexts,
} from '@offscreen/text-versioning/store';
import { storedText } from '@offscreen/text-versioning/db';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { PreparedBody } from '../bodies/body.rules.js';
import type { collectionDocumentVersion } from '../db/tables.js';
import { bodyReader } from '../document-collections.module.js';

/** A body to store, with the stored text of the version it replaces (its delta base) when it has one. */
export interface PlannedBody {
  body: PreparedBody;
  baseTextId?: string;
}

/** The join of a version to its body, a stored text of the version's own collection. */
export const bodyOf = (version: typeof collectionDocumentVersion) =>
  and(
    eq(storedText.scopeId, version.collectionId),
    eq(storedText.id, version.bodyTextId),
  );

/** A new version's stored body, which `storeBodies` has written before the version is. */
export function bodyTextIdOf(version: {
  bodyTextId: string | undefined;
}): string {
  if (version.bodyTextId === undefined) {
    throw new Error('Version body was not stored');
  }
  return version.bodyTextId;
}

/**
 * Stores each distinct new body as a text of the collection, reusing an identical live one,
 * and returns the stored-text id of every body by digest. The root lock is held. A body edited
 * from another is stored as a delta against it when the store's chain policy allows.
 */
export async function storeBodies(
  tx: Tx,
  collectionId: string,
  bodies: readonly PlannedBody[],
): Promise<Map<string, string>> {
  const distinct = [...new Map(bodies.map((b) => [b.body.sha256, b])).values()];
  const ids = await liveTextsByDigest(
    tx,
    collectionId,
    distinct.map(({ body }) => body.sha256),
  );
  const fresh = distinct.filter(({ body }) => !ids.has(body.sha256));
  const baseTexts = await bodyReader.readBodies(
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
  fresh.forEach(({ body }, index) => {
    const id = put.ids[index];
    if (id === undefined) {
      throw new Error('The store returned no id for a new body');
    }
    ids.set(body.sha256, id);
  });
  return ids;
}
