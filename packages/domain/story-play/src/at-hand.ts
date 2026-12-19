import type { Db } from '@offscreen/db';
import type { StepContext } from '@offscreen/storyteller';
import type { AttemptContext } from './attempt/context.js';
import { readLibrary, readLibraryDocument } from './reads/library.js';

/** One library entry at hand, read with its text. */
async function atHandEntry(
  db: Db,
  context: AttemptContext,
  passage: number,
  entry: { path: string; documentId: string; versionId: string },
): Promise<StepContext['atHand'][number]> {
  const document = await db.transaction((tx) =>
    readLibraryDocument(
      tx,
      { userId: context.actorId },
      {
        storyId: context.storyId,
        passage,
        documentId: entry.documentId,
        versionId: entry.versionId,
      },
    ),
  );
  if ('refused' in document) {
    throw new Error(`the document at hand ${entry.path} cannot be read`);
  }
  return {
    path: entry.path,
    title: entry.path,
    versionId: entry.versionId,
    text: document.text,
  };
}

/** Every library document at hand for the passage, read with its text. */
export async function atHandOf(
  db: Db,
  context: AttemptContext,
  passage: number,
) {
  const atHand: StepContext['atHand'][number][] = [];
  let cursor: string | undefined;
  do {
    const page = await db.transaction((tx) =>
      readLibrary(
        tx,
        { userId: context.actorId },
        {
          storyId: context.storyId,
          passage,
          ...(cursor === undefined ? {} : { cursor }),
        },
      ),
    );
    if ('refused' in page) {
      return atHand;
    }
    for (const entry of page.items) {
      if (entry.atHand) {
        atHand.push(await atHandEntry(db, context, passage, entry));
      }
    }
    cursor = page.next;
  } while (cursor !== undefined);
  return atHand;
}
