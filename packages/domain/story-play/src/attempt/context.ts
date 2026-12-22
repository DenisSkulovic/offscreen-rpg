import { eq } from 'drizzle-orm';
import { usageOf } from '@offscreen/usage/composition';
import {
  storyAttempt,
  storyStep,
  type FAILURE_REASONS,
} from '../db/tables/progression.js';
import type { Mode, StepKind } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';

export type FailureReason = (typeof FAILURE_REASONS)[number];

/** What an attempt runs under: its identities, its money and its cutoffs. */
export interface AttemptContext {
  readonly attemptId: string;
  readonly storyId: string;
  readonly stepId: string;
  readonly kind: StepKind;
  readonly mode: Mode;
  readonly actorId: string;
  readonly operationId: string;
  readonly executionRef: string;
  /** When the attempt began running; its work deadline is `deadlineMs` after this (SP-197). */
  readonly startedAt: Date;
  readonly capMicrousd: number;
}

/** The attempt's row joined to its step and the mode its operation was opened in. */
export async function readAttempt(
  config: Pick<StoryPlayConfig, 'db' | 'usage'>,
  attemptId: string,
) {
  const { db } = config;
  const [row] = await db
    .select({ attempt: storyAttempt, step: storyStep })
    .from(storyAttempt)
    .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
    .where(eq(storyAttempt.id, attemptId));
  if (row === undefined) {
    return undefined;
  }
  const operation = await usageOf(config).readOperation(db, {
    operationId: row.attempt.operationId,
  });
  // The attempt's foreign key guarantees its operation; a missing one is a defect, never `live`.
  if (operation === undefined) {
    throw new Error(`attempt ${attemptId} has no Usage operation`);
  }
  return { ...row, mode: operation.mode, operation } as const;
}
