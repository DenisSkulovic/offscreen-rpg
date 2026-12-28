// Seeds documents into a story's Library as a publication would: one managed edition on the
// story's Library. It exists for the cases that
// prove Library reads over thousands of documents, which the per-step work limits forbid
// publishing through attempts (SP-197); the reads are what those cases prove.
import { randomUUID } from 'node:crypto';
import {
  prepareManagedEdition,
  createDocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { createLibraryServices } from '@offscreen/library';
import { createStoryServices } from '@offscreen/stories';

const { captures } = createStoryServices();

export interface SeededDocument {
  readonly path: string;
  readonly text: string;
}

const BATCH = 200;

export async function seedLibrary(
  db: Db,
  owner: { readonly userId: string },
  storyId: string,
  documents: readonly SeededDocument[],
): Promise<void> {
  const manager = { scopeId: `story:${storyId}`, actorId: owner.userId };
  for (let from = 0; from < documents.length; from += BATCH) {
    const batch = documents.slice(from, from + BATCH);
    await db.transaction(async (tx) => {
      const { libraryId } = await captures.readForAdmission(tx, storyId);
      const current =
        await createDocumentCollectionServices().managed.readCurrentEdition(
          tx,
          manager,
          libraryId,
        );
      if (current.kind !== 'ok') {
        throw new Error('harness seed: the story Library edition is missing');
      }
      const prepared = prepareManagedEdition(manager, {
        collectionId: libraryId,
        operationId: randomUUID(),
        baseEdition: current.edition,
        changes: batch.map((d) => ({
          kind: 'create',
          path: d.path,
          title: d.path.split('/').at(-1) ?? d.path,
          mediaType: 'text/plain; charset=utf-8',
          body: d.text,
        })),
      });
      if (prepared.kind !== 'ok') {
        throw new Error(
          `harness seed refused: ${JSON.stringify(prepared.issues)}`,
        );
      }
      const committed =
        await createDocumentCollectionServices().managed.commitEdition(
          tx,
          manager,
          prepared.prepared,
        );
      if (committed.kind !== 'committed') {
        throw new Error(`harness seed not committed: ${committed.kind}`);
      }
    });
  }
}

/** Saves each text of one document as an edition of its own, as successive publications would. */
export async function seedRevisions(
  db: Db,
  owner: { readonly userId: string },
  storyId: string,
  path: string,
  texts: readonly string[],
): Promise<void> {
  const manager = { scopeId: `story:${storyId}`, actorId: owner.userId };
  const { changes } = createLibraryServices(createDocumentCollectionServices());
  for (const text of texts) {
    await db.transaction(async (tx) => {
      const { libraryId } = await captures.readForAdmission(tx, storyId);
      await changes.commit(
        tx,
        { libraryId, manager },
        {
          operationId: randomUUID(),
          changes: { publish: [{ path, text }], remove: [] },
        },
      );
    });
  }
}
