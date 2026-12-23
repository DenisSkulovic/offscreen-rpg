import { eq, and } from 'drizzle-orm';
import {
  type EditionChange,
  createSnapshotReadServices,
} from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import { storyPassage } from '../db/tables/progression.js';

const { stories } = createStoryTransactionServices();

const content = createSnapshotReadServices();

export interface PublishedChange {
  readonly documentId: string;
  readonly kind: 'added' | 'removed' | 'replaced';
  /** The path before and after the change; null on the side where the document does not exist. */
  readonly before: string | null;
  readonly after: string | null;
}

export interface PublishedChanges {
  readonly items: readonly PublishedChange[];
  readonly next?: string;
}

const PAGE = 50;

function kindOf(c: EditionChange): PublishedChange['kind'] {
  if (c.before === null) {
    return 'added';
  }
  return c.after === null ? 'removed' : 'replaced';
}

/**
 * The Library documents one passage's publication changed, from Document Collections' edition
 * changes (SP-147). Paths and ids only: bodies are never part of this read. `undefined` when the
 * passage or its Library does not exist.
 */
export async function readPublishedChanges(
  db: Tx,
  at: { storyId: string; passage: number; cursor?: string },
): Promise<PublishedChanges | undefined> {
  const [passage] = await db
    .select({ edition: storyPassage.libraryEdition })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, at.storyId),
        eq(storyPassage.number, at.passage),
      ),
    );
  const libraryId = await stories.readLibraryId(db, at.storyId);
  if (passage === undefined || libraryId === undefined) {
    return undefined;
  }
  const read = await content.editionChanges.readEditionChanges(
    db,
    { collectionId: libraryId, edition: passage.edition ?? 0 },
    { afterDocumentId: at.cursor, limit: PAGE + 1 },
  );
  if (read.kind !== 'ok') {
    return undefined;
  }
  const page = read.changes.slice(0, PAGE);
  const items = page.map((c) => ({
    documentId: c.documentId,
    kind: kindOf(c),
    before: c.before?.path ?? null,
    after: c.after?.path ?? null,
  }));
  const last = page.at(-1);
  return read.changes.length > PAGE && last !== undefined
    ? { items, next: last.documentId }
    : { items };
}
