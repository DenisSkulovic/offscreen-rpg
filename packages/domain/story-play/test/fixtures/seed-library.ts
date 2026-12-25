// Seeds documents into a story's Library as a publication would: one managed edition on the
// story's Library, and the spoiler class of each created document. It exists for the cases that
// prove Library reads over thousands of documents, which the per-step work limits forbid
// publishing through attempts (SP-197); the reads are what those cases prove.
import { randomUUID } from 'node:crypto';
import {
  prepareManagedEdition,
  createDocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { createStoryServices } from '@offscreen/stories';
import { storyDocumentClass } from '../../src/db/tables/record.table.js';
import { MEDIA_TYPE } from '../../src/writing/publication/library-change.mapper.js';

const { captures } = createStoryServices();

export interface SeededDocument {
  readonly path: string;
  readonly text: string;
  /** Unset is spoiler-sensitive, as a published document is by default. */
  readonly spoiler?: boolean;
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
          mediaType: MEDIA_TYPE,
          body: d.text,
        })),
      });
      if (prepared.kind !== 'ok') {
        throw new Error(`harness seed refused: ${prepared.issues.join('; ')}`);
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
      const spoiler = new Map(batch.map((d) => [d.path, d.spoiler]));
      await tx.insert(storyDocumentClass).values(
        committed.changed.map((c) => ({
          libraryId,
          documentId: c.documentId,
          class:
            spoiler.get(c.path) === false
              ? ('ordinary' as const)
              : ('spoiler_sensitive' as const),
        })),
      );
    });
  }
}
