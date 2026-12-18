import {
  commitManagedEdition,
  prepareManagedEdition,
} from '@offscreen/document-collections';
import type { PreparedNarrativeStart } from '@offscreen/content-packages';
import type { Tx } from '@offscreen/db';
import { eq } from 'drizzle-orm';
import type { ConfigurationCapture } from '@offscreen/stories';
import { story } from '@offscreen/stories/db';
import { putText, prepareText } from '../content/write.js';
import {
  MAX_DOCUMENTS_AT_HAND,
  storyPassage,
} from '../db/tables/progression.js';
import { storyDocumentClass } from '../db/tables/records.js';

export const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** The manager the story's Library is edited as (Document Collections trusts it, DC-34). */
export const managerOf = (storyId: string, actorId: string) => ({
  scopeId: `story:${storyId}`,
  actorId,
});

/** Commits the experience's documents as edition 1 and classes them ordinary; returns the edition. */
async function commitLibrary(
  tx: Tx,
  input: {
    storyId: string;
    actorId: string;
    experience: PreparedNarrativeStart;
  },
  libraryId: string,
): Promise<number> {
  const { storyId, experience } = input;
  const manager = managerOf(storyId, input.actorId);
  const prepared = prepareManagedEdition(manager, {
    collectionId: libraryId,
    operationId: storyId,
    baseEdition: 0,
    changes: experience.documents.map((d) => ({
      kind: 'create',
      path: d.path,
      title: d.title,
      mediaType: MEDIA_TYPE,
      body: d.text,
    })),
  });
  if (prepared.kind !== 'ok') {
    throw new Error(`prepared Library refused: ${prepared.issues.join('; ')}`);
  }
  const edition = await commitManagedEdition(tx, manager, prepared.prepared);
  if (edition.kind !== 'committed' && edition.kind !== 'no-op') {
    throw new Error(`prepared Library not committed: ${edition.kind}`);
  }
  if (edition.kind === 'no-op') {
    return 0;
  }
  if (edition.changed.length > 0) {
    await tx.insert(storyDocumentClass).values(
      edition.changed.map((c) => ({
        libraryId,
        documentId: c.documentId,
        class: 'ordinary',
      })),
    );
  }
  return edition.edition;
}

/**
 * Publishes a prepared experience's material as the story's Library and its authored opening as
 * passage 1, inside the start's transaction (SP-14). The experience's documents are ordinary:
 * they are the premise the participant chose, not the Storyteller's secrets (SP-63).
 */
export async function publishPrepared(
  tx: Tx,
  input: {
    readonly storyId: string;
    readonly actorId: string;
    readonly experience: PreparedNarrativeStart;
    readonly capture: ConfigurationCapture;
    readonly publishedAt: Date;
  },
): Promise<void> {
  const { storyId, experience, capture } = input;
  const [root] = await tx
    .select({ library: story.managedCollectionId })
    .from(story)
    .where(eq(story.id, storyId));
  if (root === undefined) {
    throw new Error(`story ${storyId} is missing`);
  }
  const edition = await commitLibrary(tx, input, root.library);
  const text = await putText(
    tx,
    storyId,
    await prepareText(experience.opening.passage),
  );
  await tx.insert(storyPassage).values({
    storyId,
    number: 1,
    title: experience.title,
    textId: text,
    options: experience.opening.offeredIntentions.map((o) => ({
      label: o.label,
    })),
    provenance: 'authored',
    profileRevision: capture.profile.revision,
    settings: capture.effectiveSettings,
    libraryEdition: edition,
    atHand: experience.documents
      .slice(0, MAX_DOCUMENTS_AT_HAND)
      .map((d) => d.path),
    stepId: null,
    publishedAt: input.publishedAt.toISOString(),
  });
}
