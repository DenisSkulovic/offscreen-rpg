import { desc, eq } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { storyAttempt, storyPassage } from '../db/tables/progression.js';
import { StoryAccessService } from '../story-access/story-access.service.js';
import { OpeningStepRepository } from '../starting-a-story/opening-step.repository.js';
import { StorySettingRepository } from '../story-setting/story-setting.repository.js';
import type { Actor } from '../story-play.types.js';

const access = new StoryAccessService();

/** Until the operations that call these are services that receive the access service. */
export const mayPlay = (tx: Tx, actor: Actor, storyId: string) =>
  access.mayPlay(tx, actor, storyId);
export const mayRead = (tx: Tx, actor: Actor, storyId: string) =>
  access.mayRead(tx, actor, storyId);
export const lockAndAuthorize = (tx: Tx, actor: Actor, storyId: string) =>
  access.lockForPlay(tx, actor, storyId);

const openings = new OpeningStepRepository();
const settings = new StorySettingRepository();

/** Until the reads that call these are services that receive the repositories. */
export const openingStep = (tx: Tx, storyId: string) =>
  openings.find(tx, storyId);
export const storySetting = (tx: Executor, storyId: string) =>
  settings.find(tx, storyId);
export const storyMode = (tx: Executor, storyId: string) =>
  settings.readMode(tx, storyId);

export async function latestPassage(tx: Tx, storyId: string) {
  const [passage] = await tx
    .select({ number: storyPassage.number, options: storyPassage.options })
    .from(storyPassage)
    .where(eq(storyPassage.storyId, storyId))
    .orderBy(desc(storyPassage.number))
    .limit(1);
  return passage;
}

export async function latestAttempt(tx: Tx, stepId: string) {
  const [attempt] = await tx
    .select()
    .from(storyAttempt)
    .where(eq(storyAttempt.stepId, stepId))
    .orderBy(desc(storyAttempt.number))
    .limit(1);
  return attempt;
}

export type StoryAttemptRow = typeof storyAttempt.$inferSelect;
