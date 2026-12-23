// What was recorded for a story's steps, as inspection reads it (SP-140); steps.ts shapes it.
import { asc, eq, inArray } from 'drizzle-orm';
import { modelCall } from '@offscreen/model-execution/db';
import { createUsageServices } from '@offscreen/usage/composition';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import {
  storyAttempt,
  storyPassage,
  storySetting,
  storyStep,
} from '../db/tables/progression.js';
import { storyToolCall, storyWorkspaceRevision } from '../db/tables/records.js';

/** Where a story's records and its attempts' expense are read. */
export type RecordsSource = Pick<StoryPlayConfig, 'db' | 'usage'>;

/** SP-140: each attempt's expense is its operation's settled total, read through Usage (USG-35). */
async function withExpense(
  source: RecordsSource,
  attempts: readonly (typeof storyAttempt.$inferSelect)[],
) {
  const usage = source.usage ?? createUsageServices();
  return Promise.all(
    attempts.map(async (attempt) => {
      const operation = await usage.reads.readOperation(source.db, {
        operationId: attempt.operationId,
      });
      if (operation === undefined) {
        throw new Error(`attempt ${attempt.id} has no Usage operation`);
      }
      return { attempt, expense: operation.settledMicrousd };
    }),
  );
}

/** The steps' attempts with their expense, and the model calls of those attempts (through the attempt's operation). */
async function loadAttemptRecords(source: RecordsSource, stepIds: string[]) {
  const { db } = source;
  const attemptRows = await db
    .select()
    .from(storyAttempt)
    .where(inArray(storyAttempt.stepId, stepIds))
    .orderBy(asc(storyAttempt.number));
  const attempts = await withExpense(source, attemptRows);
  const attemptIds = attemptRows.map((a) => a.id);
  const calls = await db
    .select({
      attemptId: storyAttempt.id,
      inputTextId: modelCall.inputTextId,
      resultTextId: modelCall.resultTextId,
    })
    .from(modelCall)
    .innerJoin(
      storyAttempt,
      eq(storyAttempt.operationId, modelCall.operationId),
    )
    .where(inArray(storyAttempt.id, attemptIds))
    .orderBy(asc(modelCall.ordinal));
  return { attempts, calls };
}

/** Every step of the story, oldest first, with all that was recorded for it (SP-140). */
export async function loadRecords(source: RecordsSource, storyId: string) {
  const { db } = source;
  const steps = await db
    .select()
    .from(storyStep)
    .where(eq(storyStep.storyId, storyId))
    .orderBy(asc(storyStep.base));
  const stepIds = steps.map((s) => s.id);
  const { attempts, calls } = await loadAttemptRecords(source, stepIds);
  const attemptIds = attempts.map((a) => a.attempt.id);
  const tools = await db
    .select()
    .from(storyToolCall)
    .where(inArray(storyToolCall.attemptId, attemptIds))
    .orderBy(asc(storyToolCall.sequence));
  const revisions = await db
    .select()
    .from(storyWorkspaceRevision)
    .where(inArray(storyWorkspaceRevision.stepId, stepIds))
    .orderBy(
      asc(storyWorkspaceRevision.path),
      asc(storyWorkspaceRevision.revision),
    );
  const passages = await db
    .select({
      number: storyPassage.number,
      edition: storyPassage.libraryEdition,
    })
    .from(storyPassage)
    .where(eq(storyPassage.storyId, storyId));
  const [setting] = await db
    .select({ mode: storySetting.mode })
    .from(storySetting)
    .where(eq(storySetting.storyId, storyId));
  return {
    steps,
    attempts,
    calls,
    tools,
    revisions,
    passages,
    mode: setting?.mode ?? 'live',
  };
}

export type Records = Awaited<ReturnType<typeof loadRecords>>;
