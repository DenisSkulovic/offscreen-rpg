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

/**
 * Publishes a prepared experience's material as the story's Library and its authored opening as
 * passage 1, inside the start's transaction (SP-14). The experience's documents are ordinary:
 * they are the premise the participant chose, not the Storyteller's secrets (SP-63).
 */
export async function publishPrepared(
  tx: Tx,
  input: {
    readonly storyId: string;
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
  const manager = managerOf(storyId, 'story-play');
  const prepared = prepareManagedEdition(manager, {
    collectionId: root.library,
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
  const changed = edition.kind === 'committed' ? edition.changed : [];
  if (changed.length > 0) {
    await tx.insert(storyDocumentClass).values(
      changed.map((c) => ({
        libraryId: root.library,
        documentId: c.documentId,
        class: 'ordinary',
      })),
    );
  }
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
    libraryEdition: edition.kind === 'committed' ? edition.edition : 0,
    atHand: experience.documents
      .slice(0, MAX_DOCUMENTS_AT_HAND)
      .map((d) => d.path),
    stepId: null,
    publishedAt: input.publishedAt.toISOString(),
  });
}
