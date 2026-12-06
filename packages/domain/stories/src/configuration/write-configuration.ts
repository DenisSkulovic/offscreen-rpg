import type { Tx } from '@offscreen/document-collections';
import {
  storyConfiguration,
  storyConfigurationReference,
} from '../db/tables.js';
import type { ResolvedReference } from './references.js';

/** Inserts one immutable configuration revision with its reference rows. */
export async function writeConfiguration(
  tx: Tx,
  input: {
    storyId: string;
    revision: number;
    profileId: string;
    profileRevisionId: string;
    direction: string;
    references: readonly ResolvedReference[];
  },
): Promise<void> {
  await tx.insert(storyConfiguration).values({
    storyId: input.storyId,
    revision: input.revision,
    profileId: input.profileId,
    profileRevisionId: input.profileRevisionId,
    direction: input.direction,
  });
  if (input.references.length === 0) return;
  await tx.insert(storyConfigurationReference).values(
    input.references.map((ref) => ({
      storyId: input.storyId,
      configurationRevision: input.revision,
      collectionId: ref.collectionId,
      edition: ref.edition,
      alias: ref.alias,
    })),
  );
}
