import { eq } from 'drizzle-orm';
import { lockStoryRoot } from '@offscreen/stories';
import {
  closeOperation,
  deliverability,
  financeTransaction,
} from '@offscreen/usage/composition';
import { scopeErased } from '@offscreen/text-versioning/store';
import { StoryErased } from '../text.js';
import { reportAttemptEnd } from '../attempt/reports.js';
import { mayPlay } from '../commands/story.js';
import type { CallTally, StoryPlayConfig, Tx } from '../commands/shared.js';
import { storyAttempt, storyStep } from '../db/tables/progression.js';
import { checkProposal } from '../schemas/proposal.js';
import { publish, type StepRow } from './publish-proposal.js';
import { readSealedTexts, type SealedTexts } from './sealed-texts.js';

export type PublishOutcome =
  | { readonly state: 'published'; readonly passage: number }
  | { readonly state: 'fenced' }
  | { readonly state: 'cancelled' }
  | { readonly state: 'pending' }
  | { readonly state: 'refused' };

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
  /** Read before the transaction from the sealed proposal; absent when the attempt was not sealed. */
  readonly texts: SealedTexts | undefined;
}

interface Progress {
  value?: PublishOutcome;
  storyId?: string;
  /** This call is the one that published or fenced, not a repeat that reads it (SP-224). */
  ended?: boolean;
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

/**
 * Publishes and closes the operation as delivered, or answers `pending` with no writes while
 * Usage still holds the operation back (SP-80).
 */
async function deliver(run: Run, row: StepRow): Promise<PublishOutcome> {
  const { tx, fin, config, execution, texts } = run;
  const { attempt } = row;
  if (await scopeErased(tx, row.step.storyId)) {
    // Checked under the story lock: nothing is written for an erased story (SP-204).
    throw new Cancelled();
  }
  const ready = await deliverability(tx, fin, {
    operationId: attempt.operationId,
  });
  if (ready.status === 'blocked') {
    return { state: 'pending' };
  }
  if (ready.status === 'closed') {
    // Closed under the sealed attempt (for example failed by its deadline): nothing is written.
    throw new Cancelled();
  }
  if (ready.status !== 'clear') {
    throw new Error(`the operation of a sealed step is ${ready.status}`);
  }
  const parsed = checkProposal(attempt.proposal);
  if (!parsed.ok || texts === undefined) {
    throw new Error('the sealed proposal does not parse');
  }
  const number = await publish(tx, config, row, {
    proposal: parsed.proposal,
    texts,
  });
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
  return { state: 'published', passage: number };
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
    progress.ended = true;
  } else {
    progress.value = await deliver(run, row);
    progress.ended = progress.value.state === 'published';
  }
}

/** The sealed proposal's texts, read outside the transaction; the locked row is rechecked inside it. */
async function sealedTexts(
  config: StoryPlayConfig,
  attemptId: string,
): Promise<SealedTexts | undefined> {
  const [row] = await config.db
    .select({ attempt: storyAttempt, step: storyStep })
    .from(storyAttempt)
    .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
    .where(eq(storyAttempt.id, attemptId));
  const parsed =
    row?.attempt.state === 'sealed' && checkProposal(row.attempt.proposal);
  return row !== undefined && parsed && parsed.ok
    ? await readSealedTexts(config.db, row.step, parsed.proposal)
    : undefined;
}

/** SP-80 to SP-85: publishes the sealed proposal of an attempt, once, in one finance transaction. */
export async function publishStep(
  config: StoryPlayConfig,
  attemptId: string,
  execution: string,
  tally?: Readonly<CallTally>,
): Promise<PublishOutcome> {
  const progress: Progress = {};
  try {
    const texts = await sealedTexts(config, attemptId);
    const result = await financeTransaction(config.db, (tx, fin) =>
      publishInTransaction(
        { tx, fin, config, execution, texts },
        attemptId,
        progress,
      ),
    );
    if (result.status === 'commitUnknown') {
      throw new Error('the publication outcome is unknown; publish again');
    }
    if (result.status !== 'committed') {
      throw new Error(`publication not committed: ${result.status}`);
    }
  } catch (error) {
    if (error instanceof Cancelled || error instanceof StoryErased) {
      return { state: 'cancelled' };
    }
    throw error;
  }
  const value = progress.value ?? { state: 'refused' as const };
  await announce(config, value, progress.storyId);
  if (progress.ended === true) {
    await reportAttemptEnd(
      config,
      attemptId,
      value.state === 'fenced'
        ? { outcome: 'failed', reason: 'cancelled', tally }
        : { outcome: 'published', tally },
    );
  }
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
