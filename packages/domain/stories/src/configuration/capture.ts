import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/document-collections';
import { readProfileRevision } from '@offscreen/storyteller';
import { decodeDirection } from './write-configuration.js';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/tables.js';

export interface ConfigurationCapture {
  readonly storyId: string;
  readonly configurationRevision: number;
  readonly direction: string;
  readonly profile: {
    readonly profileId: string;
    readonly revisionId: string;
    readonly revision: number;
    /** Exactly the skill versions of the captured revision, as readProfileRevision exposes them. */
    readonly skillVersionIds: readonly string[];
  };
  readonly references: readonly {
    readonly collectionId: string;
    readonly edition: number;
    readonly alias: string;
    /** Frozen adoption identity `<collection_id>@<edition>` (R1-9). */
    readonly adoptionId: string;
  }[];
}

/**
 * The exact current configuration for Play admission. Takes no lock of its own:
 * the caller already holds its prefix of the global lock order (story root,
 * member row, ...). Throws on an inconsistent story (missing row is an
 * integrity failure for a caller that holds the story).
 */
export async function readCaptureForAdmission(
  tx: Tx,
  storyId: string,
): Promise<ConfigurationCapture> {
  const [root] = await tx
    .select({ revision: story.currentConfigurationRevision })
    .from(story)
    .where(eq(story.id, storyId));
  if (!root) throw new Error('story not found');
  const [config] = await tx
    .select({
      profileId: storyConfiguration.profileId,
      profileRevisionId: storyConfiguration.profileRevisionId,
      direction: storyConfiguration.direction,
    })
    .from(storyConfiguration)
    .where(
      and(
        eq(storyConfiguration.storyId, storyId),
        eq(storyConfiguration.revision, root.revision),
      ),
    );
  if (!config) throw new Error('story configuration missing');
  const profile = await readProfileRevision(tx, {
    profileId: config.profileId,
    revisionId: config.profileRevisionId,
  });
  const refs = await tx
    .select({
      collectionId: storyConfigurationReference.collectionId,
      edition: storyConfigurationReference.edition,
      alias: storyConfigurationReference.alias,
    })
    .from(storyConfigurationReference)
    .where(
      and(
        eq(storyConfigurationReference.storyId, storyId),
        eq(storyConfigurationReference.configurationRevision, root.revision),
      ),
    )
    .orderBy(asc(storyConfigurationReference.alias));
  return {
    storyId,
    configurationRevision: root.revision,
    direction: decodeDirection(config.direction),
    profile: {
      profileId: profile.profileId,
      revisionId: profile.revisionId,
      revision: profile.revision,
      skillVersionIds: profile.skillVersionIds,
    },
    references: refs.map((r) => ({
      ...r,
      adoptionId: `${r.collectionId}@${r.edition}`,
    })),
  };
}
