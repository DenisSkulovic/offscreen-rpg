import { desc, eq } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  AuthorityDenied,
  lockStoryRoot,
  readCurrentParticipant,
} from '@offscreen/stories';
import { storyAttempt, storyPassage } from '../db/tables/progression.js';
import { Refused } from '../story-play.errors.js';
import { StoryOpeningRepository } from '../starting-a-story/story-opening.repository.js';
import { refuse } from '../refusal.mapper.js';
import type { Actor, Mode } from '../story-play.types.js';

/** SP-99: a missing story, a non-member and a member without the capability answer alike. */
export async function mayPlay(
  tx: Tx,
  actor: Actor,
  storyId: string,
): Promise<boolean> {
  try {
    for (const capability of ['read', 'play'] as const) {
      await readCurrentParticipant(tx, {
        storyId,
        userId: actor.userId,
        capability,
      });
    }
    return true;
  } catch (error) {
    if (error instanceof AuthorityDenied) {
      return false;
    }
    throw error;
  }
}

/** SP-99: read authority alone; a missing story, a non-member and a removed member answer alike. */
export async function mayRead(
  tx: Tx,
  actor: Actor,
  storyId: string,
): Promise<boolean> {
  try {
    await readCurrentParticipant(tx, {
      storyId,
      userId: actor.userId,
      capability: 'read',
    });
    return true;
  } catch (error) {
    if (error instanceof AuthorityDenied) {
      return false;
    }
    throw error;
  }
}

/** Locks the story root, then requires play authority (SP-33); anything else is `not_found`. */
export async function lockAndAuthorize(
  tx: Tx,
  actor: Actor,
  storyId: string,
): Promise<void> {
  const root = await lockStoryRoot(tx, storyId);
  if (root === undefined || !(await mayPlay(tx, actor, storyId))) {
    throw new Refused(refuse('not_found'));
  }
}

const openings = new StoryOpeningRepository();

/** Until the reads that call these are services that receive the repository. */
export const openingStep = (tx: Tx, storyId: string) =>
  openings.findOpeningStep(tx, storyId);
export const storySetting = (tx: Executor, storyId: string) =>
  openings.findSetting(tx, storyId);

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

export async function storyMode(tx: Executor, storyId: string): Promise<Mode> {
  const setting = await storySetting(tx, storyId);
  if (setting === undefined) {
    throw new Error(`story ${storyId} has no setting`);
  }
  return setting.mode;
}
