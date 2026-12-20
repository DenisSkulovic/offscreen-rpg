import { eq } from 'drizzle-orm';
import { readOperation } from '@offscreen/usage/composition';
import type { Db } from '@offscreen/db';
import {
  storyAttempt,
  storyStep,
  type FAILURE_REASONS,
} from '../db/tables/progression.js';
import type { Mode, StepKind } from '../commands/shared.js';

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
export async function readAttempt(db: Db, attemptId: string) {
  const [row] = await db
    .select({ attempt: storyAttempt, step: storyStep })
    .from(storyAttempt)
    .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
    .where(eq(storyAttempt.id, attemptId));
  if (row === undefined) {
    return undefined;
  }
  const operation = await readOperation(db, {
    operationId: row.attempt.operationId,
  });
  const mode = operation?.mode === 'scripted' ? 'scripted' : 'live';
  return { ...row, mode } as const;
}
