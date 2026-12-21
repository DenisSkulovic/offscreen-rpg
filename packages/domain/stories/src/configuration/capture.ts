import { and, asc, eq } from 'drizzle-orm';
import {
  readProfileRevision,
  type WriterFacingSettingsV1,
} from '@offscreen/storyteller';
import type { Tx } from '@offscreen/db';
import {
  resolveEffectiveSettings,
  storedCreativeSettingsSchema,
  type EffectiveSettings,
  type StoredCreativeSettings,
} from './creative-settings.js';
import { decodeDirection } from './write-configuration.js';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/tables.js';

export interface ConfigurationCapture {
  readonly storyId: string;
  /** The story's Library: its managed collection, which holds its documents. */
  readonly libraryId: string;
  readonly configurationRevision: number;
  readonly direction: string;
  readonly profile: {
    readonly profileId: string;
    readonly revisionId: string;
    readonly revision: number;
    /** Exactly the skill versions of the captured revision, as readProfileRevision exposes them. */
    readonly skillVersionIds: readonly string[];
    readonly creativeDefaults: WriterFacingSettingsV1 | null;
  };
  /** Exactly as stored on the captured revision. */
  readonly creativeSettings: StoredCreativeSettings;
  readonly effectiveSettings: EffectiveSettings;
  readonly references: readonly {
    readonly collectionId: string;
    readonly edition: number;
    readonly alias: string;
    /** Frozen adoption identity `<collection_id>@<edition>` (R1-9). */
    readonly adoptionId: string;
  }[];
}

/** Stored settings that no longer parse are an integrity failure, not a client outcome. */
export function capturedSettings(
  stored: unknown,
  profileDefaults: WriterFacingSettingsV1 | null,
): Pick<ConfigurationCapture, 'creativeSettings' | 'effectiveSettings'> {
  const creativeSettings = storedCreativeSettingsSchema.parse(stored);
  return {
    creativeSettings,
    effectiveSettings: resolveEffectiveSettings(
      profileDefaults,
      creativeSettings,
    ),
  };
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
  /** An admitted revision; the current one when omitted. */
  revision?: number,
): Promise<ConfigurationCapture> {
  const [root] = await tx
    .select({
      revision: story.currentConfigurationRevision,
      libraryId: story.managedCollectionId,
    })
    .from(story)
    .where(eq(story.id, storyId));
  if (!root) {
    throw new Error('story not found');
  }
  const captured = revision ?? root.revision;
  const [config] = await tx
    .select({
      profileId: storyConfiguration.profileId,
      profileRevisionId: storyConfiguration.profileRevisionId,
      direction: storyConfiguration.direction,
      creativeSettings: storyConfiguration.creativeSettings,
    })
    .from(storyConfiguration)
    .where(
      and(
        eq(storyConfiguration.storyId, storyId),
        eq(storyConfiguration.revision, captured),
      ),
    );
  if (!config) {
    throw new Error('story configuration missing');
  }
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
        eq(storyConfigurationReference.configurationRevision, captured),
      ),
    )
    .orderBy(asc(storyConfigurationReference.alias));
  return {
    storyId,
    libraryId: root.libraryId,
    configurationRevision: captured,
    direction: decodeDirection(config.direction),
    profile: {
      profileId: profile.profileId,
      revisionId: profile.revisionId,
      revision: profile.revision,
      skillVersionIds: profile.skillVersionIds,
      creativeDefaults: profile.creativeDefaults,
    },
    ...capturedSettings(config.creativeSettings, profile.creativeDefaults),
    references: refs.map((r) => ({
      ...r,
      adoptionId: `${r.collectionId}@${String(r.edition)}`,
    })),
  };
}
