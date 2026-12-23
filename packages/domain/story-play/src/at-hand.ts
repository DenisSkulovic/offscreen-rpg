import {
  type EditionRef,
  createSnapshotReadServices,
} from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import type { StepContext } from '@offscreen/storyteller';
import { z } from 'zod';
import type { RunningAttempt } from './writing-a-passage/running-attempt.types.js';
import { findPassage } from './reads/passages.js';
import { allow, inSnapshot } from './workspace/library-scope.js';

const { stories } = createStoryTransactionServices();

const content = createSnapshotReadServices();

type AtHand = StepContext['atHand'][number];

/** One document at hand with its text; nothing where the edition has no document at the path. */
async function atHandEntry(
  tx: Tx,
  ref: EditionRef,
  path: string,
): Promise<AtHand[]> {
  const listed = await content.exactReads.listDocumentsByPathAt(tx, {
    ref,
    path,
    limit: 1,
    authorize: allow,
  });
  const found = listed.kind === 'ok' ? listed.documents[0] : undefined;
  if (found === undefined) {
    return [];
  }
  const read = await content.exactReads.readDocumentAt(tx, {
    ref,
    documentId: found.documentId,
    versionId: found.versionId,
    authorize: allow,
  });
  if (read.kind !== 'ok') {
    throw new Error(`the document at hand ${path} cannot be read`);
  }
  return [{ path, text: read.text }];
}

/**
 * SP-53: every document at hand for the passage, with its text at that passage's Library edition.
 * This is the Storyteller's read, so spoiler classes, which limit what a participant sees, do not
 * apply.
 */
export async function atHandOf(
  db: Db,
  context: RunningAttempt,
  passage: number,
): Promise<AtHand[]> {
  return inSnapshot(db, async (tx) => {
    const row = await findPassage(tx, context.storyId, passage);
    const libraryId = await stories.readLibraryId(tx, context.storyId);
    if (row === undefined || libraryId === undefined) {
      return [];
    }
    const ref = {
      collectionId: libraryId,
      edition: row.libraryEdition ?? 0,
    };
    const paths = [...new Set(z.array(z.string()).parse(row.atHand))].sort();
    const atHand: AtHand[] = [];
    for (const path of paths) {
      atHand.push(...(await atHandEntry(tx, ref, path)));
    }
    return atHand;
  });
}
