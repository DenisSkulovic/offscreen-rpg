import { and, eq } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import type { ConfigurationCapture } from '@offscreen/stories';
import { toStepCapture } from '../admitting-an-attempt/step-capture.mapper.js';
import { storyStep } from '../db/tables/progression.js';

/** The opening step of a story: the first one, which its start makes. */
export class OpeningStepRepository {
  async save(
    tx: Tx,
    step: {
      stepId: string;
      storyId: string;
      configuration: ConfigurationCapture;
    },
  ): Promise<void> {
    await tx.insert(storyStep).values({
      id: step.stepId,
      storyId: step.storyId,
      base: 0,
      kind: 'opening',
      configurationRevision: step.configuration.configurationRevision,
      capture: toStepCapture(step.configuration),
    });
  }

  async find(tx: Tx, storyId: string) {
    const [step] = await tx
      .select()
      .from(storyStep)
      .where(and(eq(storyStep.storyId, storyId), eq(storyStep.base, 0)));
    return step;
  }
}
