import { eq } from 'drizzle-orm';
import { lockStoryRoot } from '@offscreen/stories';
import {
  clearance,
  closeOperation,
  financeTransaction,
} from '@offscreen/usage/composition';
import { mayPlay } from '../commands/story.js';
import type { StoryPlayConfig, Tx } from '../commands/shared.js';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { checkProposal } from '../schemas/proposal.js';
import { publish, type StepRow } from './publish-proposal.js';

export type PublishOutcome =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'fenced' }
  | { readonly state: 'cancelled' }
  | { readonly state: 'pending' }
  | { readonly state: 'refused' };

/** Thrown inside the transaction so nothing publishes until Usage clears the operation (SP-80). */
class NotYetClear extends Error {
  constructor() {
    super('the step is not yet clear');
    this.name = 'NotYetClear';
  }
}
class Cancelled extends Error {
  constructor() {
    super('the operation was closed as failed');
    this.name = 'Cancelled';
  }
}

type Fin = Parameters<typeof closeOperation>[1];

interface Run {
  readonly tx: Tx;
  readonly fin: Fin;
  readonly config: StoryPlayConfig;
  readonly execution: string;
}

interface Progress {
  value?: PublishOutcome;
  storyId?: string;
}

/** Locks the story root, then the attempt and its step. */
async function lockedRow(
  tx: Tx,
  attemptId: string,
  progress: Progress,
): Promise<StepRow | undefined> {
  const [first] = await tx
    .select({ storyId: storyStep.storyId })
    .from(storyAttempt)
    .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
    .where(eq(storyAttempt.id, attemptId));
  if (first === undefined) {
    return undefined;
  }
  progress.storyId = first.storyId;
  await lockStoryRoot(tx, first.storyId);
  const [row] = await tx
    .select({ attempt: storyAttempt, step: storyStep })
    .from(storyAttempt)
    .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
    .where(eq(storyAttempt.id, attemptId))
    .for('update', { of: storyAttempt });
  return row;
}

/** The participant may no longer play: the attempt is fenced and its operation closed as failed. */
async function fence(run: Run, row: StepRow): Promise<void> {
  const { tx, fin, config, execution } = run;
  const { attempt } = row;
  await tx
    .update(storyAttempt)
    .set({ state: 'fenced', updatedAt: config.clock().toISOString() })
    .where(eq(storyAttempt.id, attempt.id));
  const closed = await closeOperation(tx, fin, {
    operationId: attempt.operationId,
    execution,
    outcome: 'failed',
  });
  if (closed.status !== 'closed') {
    throw new Error(`fenced close refused: ${closed.status}`);
  }
}

/** Publishes, closes the operation as delivered and requires Usage to clear it. */
async function deliver(run: Run, row: StepRow): Promise<number> {
  const { tx, fin, config, execution } = run;
  const { attempt } = row;
  const parsed = checkProposal(attempt.proposal);
  if (!parsed.ok) {
    throw new Error('the sealed proposal does not parse');
  }
  const number = await publish(tx, config, row, parsed.proposal);
  const closed = await closeOperation(tx, fin, {
    operationId: attempt.operationId,
    execution,
    outcome: 'delivered',
  });
  if (closed.status === 'conflict') {
    throw new Cancelled();
  }
  if (closed.status !== 'closed') {
    throw new Error(`delivered close refused: ${closed.status}`);
  }
  if ((await clearance(tx, attempt.operationId)).status === 'blocked') {
    throw new NotYetClear();
  }
  return number;
}

/** The transaction body: records the outcome in `progress`. */
async function publishInTransaction(
  run: Run,
  attemptId: string,
  progress: Progress,
): Promise<void> {
  const { tx, execution } = run;
  const row = await lockedRow(tx, attemptId, progress);
  if (row === undefined) {
    progress.value = { state: 'refused' };
    return;
  }
  const { attempt, step } = row;
  if (step.publishedPassage !== null) {
    progress.value = { state: 'published', passage: step.publishedPassage };
  } else if (attempt.state !== 'sealed' || attempt.executionRef !== execution) {
    progress.value = { state: 'refused' };
  } else if (!(await mayPlay(tx, { userId: attempt.actorId }, step.storyId))) {
    await fence(run, row);
    progress.value = { state: 'fenced' };
  } else {
    const passage = await deliver(run, row);
    progress.value = { state: 'published', passage };
  }
}

/** SP-80 to SP-85: publishes the sealed proposal of an attempt, once, in one finance transaction. */
export async function publishStep(
  config: StoryPlayConfig,
  attemptId: string,
  execution: string,
): Promise<PublishOutcome> {
  const progress: Progress = {};
  try {
    const result = await financeTransaction(config.db, (tx, fin) =>
      publishInTransaction({ tx, fin, config, execution }, attemptId, progress),
    );
    if (result.status === 'commitUnknown') {
      throw new Error('the publication outcome is unknown; publish again');
    }
    if (result.status !== 'committed') {
      throw new Error(`publication not committed: ${result.status}`);
    }
  } catch (error) {
    if (error instanceof NotYetClear) {
      return { state: 'pending' };
    }
    if (error instanceof Cancelled) {
      return { state: 'cancelled' };
    }
    throw error;
  }
  const value = progress.value ?? { state: 'refused' as const };
  await announce(config, value, progress.storyId);
  return value;
}

/** SP-180: a published or fenced step changes the story view, so its readers are told. */
async function announce(
  config: StoryPlayConfig,
  value: PublishOutcome,
  storyId: string | undefined,
): Promise<void> {
  if (
    storyId === undefined ||
    (value.state !== 'published' && value.state !== 'fenced')
  ) {
    return;
  }
  try {
    await config.notify(storyId);
  } catch {
    // A lost notice is only a refresh hint.
  }
}
