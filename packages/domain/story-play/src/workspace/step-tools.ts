import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { LocalToolBinding } from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import type { ProfilePinService } from '@offscreen/storyteller';
import { storyPassage, storyStep } from '../db/tables/progression.js';
import { workspaceBindings } from './bindings.js';

/** What the step's tools need of its captured configuration. */
const captureTools = z.looseObject({
  libraryId: z.string(),
  profile: z.looseObject({ skillVersionIds: z.array(z.string()) }),
  references: z.array(
    z.looseObject({
      collectionId: z.string(),
      edition: z.int(),
      alias: z.string(),
    }),
  ),
});

/**
 * The Storyteller's tools for one attempt of a step (SP-54): the Library as of the step's base
 * passage, the capture's reference Libraries at their captured editions, and the skills of the
 * captured profile revision.
 */
export async function stepToolBindings(o: {
  readonly db: Db;
  readonly storyId: string;
  readonly stepId: string;
  readonly attemptId: string;
  readonly skillSources: Pick<ProfilePinService, 'openSkills'>;
}): Promise<LocalToolBinding[]> {
  const { db, storyId, stepId } = o;
  const [step] = await db
    .select({ base: storyStep.base, capture: storyStep.capture })
    .from(storyStep)
    .where(eq(storyStep.id, stepId));
  if (step === undefined) {
    throw new Error('the step does not exist');
  }
  const capture = captureTools.parse(step.capture);
  const [base] = await db
    .select({ edition: storyPassage.libraryEdition })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, storyId),
        eq(storyPassage.number, step.base),
      ),
    );
  const { skillVersionIds } = capture.profile;
  return workspaceBindings({
    ...o,
    // Skill tools exist only when the captured revision has skills (SP-54).
    ...(skillVersionIds.length === 0
      ? {}
      : { skillSource: await o.skillSources.openSkills(db, skillVersionIds) }),
    libraries: {
      own: { collectionId: capture.libraryId, edition: base?.edition ?? 0 },
      references: capture.references,
    },
  });
}
