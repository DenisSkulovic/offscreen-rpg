import { and, desc, eq } from 'drizzle-orm';
import type { Executor } from '@offscreen/db';
import {
  AuthorityDenied,
  lockStoryRoot,
  readCurrentParticipant,
} from '@offscreen/stories';
import {
  storyAttempt,
  storyPassage,
  storySetting as storySettingTable,
  storyStep,
} from '../db/tables/progression.js';
import { Refused, refuse, type Actor, type Mode, type Tx } from './shared.js';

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

export async function openingStep(tx: Tx, storyId: string) {
  const [step] = await tx
    .select()
    .from(storyStep)
    .where(and(eq(storyStep.storyId, storyId), eq(storyStep.base, 0)));
  return step;
}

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

/** The story's mode (SP-120) and inspection opt-in (SP-140), written once by its start. */
export async function storySetting(
  tx: Executor,
  storyId: string,
): Promise<{ mode: Mode; inspect: boolean } | undefined> {
  const [row] = await tx
    .select({
      mode: storySettingTable.mode,
      inspect: storySettingTable.inspect,
    })
    .from(storySettingTable)
    .where(eq(storySettingTable.storyId, storyId));
  return (
    row && {
      mode: row.mode === 'live' ? 'live' : 'scripted',
      inspect: row.inspect,
    }
  );
}

export async function storyMode(tx: Executor, storyId: string): Promise<Mode> {
  const setting = await storySetting(tx, storyId);
  if (setting === undefined) {
    throw new Error(`story ${storyId} has no setting`);
  }
  return setting.mode;
}
