import { and, desc, eq } from 'drizzle-orm';
import type { ObserveEffect } from '@offscreen/agents/composition';
import type { Db, Tx } from '@offscreen/db';
import { createStoryTransactionServices } from '@offscreen/stories';
import {
  assertStoryLive,
  putText,
  StoryErased,
  type PreparedText,
} from '../text.js';
import { storyStep } from '../db/tables/progression.js';
import { storyToolCall, storyWorkspaceRevision } from '../db/tables/records.js';
import { liveFiles, MAX_WORKSPACE_FILES, WorkspaceRefusal } from './files.js';

const { stories } = createStoryTransactionServices();

/** A path's new text, or its deletion when `text` is absent. */
export type Change =
  { path: string; text: PreparedText } | { path: string; text?: undefined };

export interface CommitContext {
  readonly db: Db;
  readonly storyId: string;
  readonly stepId: string;
  readonly attemptId: string;
  /** The call a mutation records with its revisions in one transaction. */
  readonly call: {
    readonly effectKey: string;
    readonly tool: string;
    readonly inputDigest: string;
  };
}

/** The next revision of the change's path: a text, or a deletion. */
async function insertRevision(
  tx: Tx,
  ctx: CommitContext,
  change: Change,
): Promise<void> {
  const { storyId, stepId, attemptId, call } = ctx;
  const [last] = await tx
    .select({ revision: storyWorkspaceRevision.revision })
    .from(storyWorkspaceRevision)
    .where(
      and(
        eq(storyWorkspaceRevision.stepId, stepId),
        eq(storyWorkspaceRevision.path, change.path),
      ),
    )
    .orderBy(desc(storyWorkspaceRevision.revision))
    .limit(1);
  const textId =
    change.text === undefined ? null : await putText(tx, storyId, change.text);
  await tx.insert(storyWorkspaceRevision).values({
    storyId,
    stepId,
    path: change.path,
    revision: (last?.revision ?? 0) + 1,
    textId,
    deleted: textId === null,
    attemptId,
    toolCallKey: call.effectKey,
  });
}

/** One transaction: the call row, then each revision. The step must not have published. */
async function writeChanges(
  ctx: CommitContext,
  changes: readonly Change[],
): Promise<void> {
  const { db, storyId, stepId, attemptId, call } = ctx;
  await db.transaction(async (tx) => {
    await stories.lockRoot(tx, storyId);
    await assertStoryLive(tx, storyId);
    const [step] = await tx
      .select({ published: storyStep.publishedPassage })
      .from(storyStep)
      .where(eq(storyStep.id, stepId))
      .for('update');
    if (step?.published !== null) {
      throw new WorkspaceRefusal('workspace-closed');
    }
    const paths = new Set((await liveFiles(tx, stepId)).map((f) => f.path));
    for (const change of changes) {
      if (change.text === undefined) {
        paths.delete(change.path);
      } else {
        paths.add(change.path);
      }
    }
    if (paths.size > MAX_WORKSPACE_FILES) {
      throw new WorkspaceRefusal('too-many-files');
    }
    await tx.insert(storyToolCall).values({
      storyId,
      attemptId,
      effectKey: call.effectKey,
      tool: call.tool,
      inputDigest: call.inputDigest,
      state: 'applied',
    });
    for (const change of changes) {
      await insertRevision(tx, ctx, change);
    }
  });
}

/** Commits and reports the effect: `known-applied` once written, `known-no-effect` on a refusal. */
export async function commitChanges(
  ctx: CommitContext,
  observe: ObserveEffect,
  changes: readonly Change[],
): Promise<void> {
  try {
    await writeChanges(ctx, changes);
  } catch (error) {
    if (error instanceof WorkspaceRefusal || error instanceof StoryErased) {
      observe({ kind: 'known-no-effect' });
    }
    throw error;
  }
  observe({ kind: 'known-applied', receiptRef: ctx.call.effectKey });
}
