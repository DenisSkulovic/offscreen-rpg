import { and, eq } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import type { ConfigurationCapture } from '@offscreen/stories';
import { toStepCapture } from '../admitting-an-attempt/step-capture.mapper.js';
import { storySetting, storyStep } from '../db/tables/progression.js';
import type { Mode } from '../story-play.types.js';

/** What a start writes about its story: the story's setting and its opening step. */
export class StoryOpeningRepository {
  /** The story's mode (SP-120) and inspection opt-in (SP-140), written once by its start. */
  async saveSetting(
    tx: Tx,
    setting: { storyId: string; mode: Mode; inspect: boolean },
  ): Promise<void> {
    await tx.insert(storySetting).values(setting);
  }

  async findSetting(
    tx: Executor,
    storyId: string,
  ): Promise<{ mode: Mode; inspect: boolean } | undefined> {
    const [row] = await tx
      .select({ mode: storySetting.mode, inspect: storySetting.inspect })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    return (
      row && {
        mode: row.mode === 'live' ? 'live' : 'scripted',
        inspect: row.inspect,
      }
    );
  }

  async saveOpeningStep(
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

  async findOpeningStep(tx: Tx, storyId: string) {
    const [step] = await tx
      .select()
      .from(storyStep)
      .where(and(eq(storyStep.storyId, storyId), eq(storyStep.base, 0)));
    return step;
  }
}
