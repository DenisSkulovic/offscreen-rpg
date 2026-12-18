import { asc, eq, and } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import {
  storyConfiguration,
  storyConfigurationReference,
} from '@offscreen/stories/db';
import {
  skillVersion,
  storytellerProfileRevision,
  storytellerProfileRevisionSkill,
} from '@offscreen/storyteller/db';
import {
  WORKBENCH_REFERENCES_MAX,
  WORKBENCH_SKILLS_MAX,
  workbenchContextSchema,
  type WorkbenchContext,
} from '../schemas/inspection.js';

/**
 * The configuration an admission was pinned to, as ids, numbers and names only: no profile
 * body, description, direction, settings, skill tree or digest. Reads the exact pinned
 * revision, never the story's current one. A missing or inconsistent row is `corrupt`;
 * database errors propagate.
 */
export async function readContextMetadata(
  tx: Tx,
  storyId: string,
  admission: {
    configurationRevision: number;
    baseSequence: number;
    chosenOptionOrdinal: number | null;
  },
): Promise<WorkbenchContext> {
  const [profile] = await tx
    .select({
      profileId: storyConfiguration.profileId,
      revisionId: storytellerProfileRevision.id,
      revision: storytellerProfileRevision.revision,
      name: storytellerProfileRevision.name,
    })
    .from(storyConfiguration)
    .innerJoin(
      storytellerProfileRevision,
      and(
        eq(storytellerProfileRevision.profileId, storyConfiguration.profileId),
        eq(storytellerProfileRevision.id, storyConfiguration.profileRevisionId),
      ),
    )
    .where(
      and(
        eq(storyConfiguration.storyId, storyId),
        eq(storyConfiguration.revision, admission.configurationRevision),
      ),
    );
  if (profile === undefined) {
    return { state: 'unavailable', coverage: 'corrupt' };
  }

  // One row past the limit shows that the list is cut.
  const skills = await tx
    .select({
      skillVersionId: skillVersion.id,
      name: skillVersion.name,
      version: skillVersion.version,
    })
    .from(storytellerProfileRevisionSkill)
    .innerJoin(
      skillVersion,
      eq(skillVersion.id, storytellerProfileRevisionSkill.skillVersionId),
    )
    .where(
      eq(storytellerProfileRevisionSkill.profileRevisionId, profile.revisionId),
    )
    .orderBy(asc(skillVersion.id))
    .limit(WORKBENCH_SKILLS_MAX + 1);

  // A fifth pin breaks the owner's limit, so the set is corrupt, not cut.
  const references = await tx
    .select({
      alias: storyConfigurationReference.alias,
      collectionId: storyConfigurationReference.collectionId,
      edition: storyConfigurationReference.edition,
    })
    .from(storyConfigurationReference)
    .where(
      and(
        eq(storyConfigurationReference.storyId, storyId),
        eq(
          storyConfigurationReference.configurationRevision,
          admission.configurationRevision,
        ),
      ),
    )
    .orderBy(asc(storyConfigurationReference.alias))
    .limit(WORKBENCH_REFERENCES_MAX + 1);
  if (references.length > WORKBENCH_REFERENCES_MAX) {
    return { state: 'unavailable', coverage: 'corrupt' };
  }

  const context = workbenchContextSchema.safeParse({
    state: 'available',
    configurationRevision: admission.configurationRevision,
    baseSequence: admission.baseSequence,
    chosenOptionOrdinal: admission.chosenOptionOrdinal,
    profile: {
      profileId: profile.profileId,
      revisionId: profile.revisionId,
      revision: profile.revision,
      name: profile.name,
    },
    skills: skills.slice(0, WORKBENCH_SKILLS_MAX),
    skillsTruncated: skills.length > WORKBENCH_SKILLS_MAX,
    references,
  });
  return context.success
    ? context.data
    : { state: 'unavailable', coverage: 'corrupt' };
}
