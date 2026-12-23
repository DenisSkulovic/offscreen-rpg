import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/stories.table.js';
import { encodeDirection } from './direction.mapper.js';
import type { ResolvedReference } from './reference.rules.js';

/** One configuration revision to insert, with its references. */
export interface NewConfiguration {
  readonly storyId: string;
  readonly revision: number;
  readonly profileId: string;
  readonly profileRevisionId: string;
  readonly direction: string;
  readonly storytellerPrompt: string | null;
  readonly references: readonly ResolvedReference[];
}

const revisionOf = (storyId: string, revision: number) =>
  and(
    eq(storyConfiguration.storyId, storyId),
    eq(storyConfiguration.revision, revision),
  );

const referencesAt = (storyId: string, revision: number) =>
  and(
    eq(storyConfigurationReference.storyId, storyId),
    eq(storyConfigurationReference.configurationRevision, revision),
  );

const referenceColumns = {
  collectionId: storyConfigurationReference.collectionId,
  edition: storyConfigurationReference.edition,
  alias: storyConfigurationReference.alias,
};

/** The immutable configuration revisions, their reference rows and the story's current one. */
export class ConfigurationRepository {
  async insert(tx: Tx, input: NewConfiguration): Promise<void> {
    await tx.insert(storyConfiguration).values({
      storyId: input.storyId,
      revision: input.revision,
      profileId: input.profileId,
      profileRevisionId: input.profileRevisionId,
      direction: encodeDirection(input.direction),
      storytellerPrompt: input.storytellerPrompt,
    });
    if (input.references.length === 0) {
      return;
    }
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

  async setCurrentRevision(
    tx: Tx,
    storyId: string,
    revision: number,
  ): Promise<void> {
    await tx
      .update(story)
      .set({ currentConfigurationRevision: revision })
      .where(eq(story.id, storyId));
  }

  /** A revision with its direction as stored. */
  async find(tx: Tx, storyId: string, revision: number) {
    const [row] = await tx
      .select({
        profileId: storyConfiguration.profileId,
        profileRevisionId: storyConfiguration.profileRevisionId,
        direction: storyConfiguration.direction,
        storytellerPrompt: storyConfiguration.storytellerPrompt,
      })
      .from(storyConfiguration)
      .where(revisionOf(storyId, revision));
    return row;
  }

  /** What a save carries forward of a revision's profile. */
  async findProfile(tx: Tx, storyId: string, revision: number) {
    const [row] = await tx
      .select({
        profileId: storyConfiguration.profileId,
        profileRevisionId: storyConfiguration.profileRevisionId,
        storytellerPrompt: storyConfiguration.storytellerPrompt,
      })
      .from(storyConfiguration)
      .where(revisionOf(storyId, revision));
    return row;
  }

  /** A revision's references in alias order. */
  async listReferences(tx: Tx, storyId: string, revision: number) {
    return await tx
      .select(referenceColumns)
      .from(storyConfigurationReference)
      .where(referencesAt(storyId, revision))
      .orderBy(asc(storyConfigurationReference.alias));
  }

  /** A revision's references by collection, for a save to carry forward. */
  async findCarriedReferences(
    tx: Tx,
    storyId: string,
    revision: number,
  ): Promise<Map<string, { edition: number; alias: string }>> {
    const rows = await tx
      .select(referenceColumns)
      .from(storyConfigurationReference)
      .where(referencesAt(storyId, revision));
    return new Map(
      rows.map((r) => [r.collectionId, { edition: r.edition, alias: r.alias }]),
    );
  }
}
