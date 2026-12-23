import { createStoryTransactionServices } from '@offscreen/stories';
import {
  latestAttempt,
  mayPlay,
  openingStep,
  storyMode,
  type StoryAttemptRow,
} from './story.js';
import { asc, eq, ne, and } from 'drizzle-orm';
import { storyToolCall } from '../db/tables/records.js';
import { activityOf } from '../schemas/proposal.js';
import { FAILURE_REASONS, type StepState } from '../schemas/shapes.js';
import type { Actor, Mode, StepKind } from '../story-play.types.js';
import type { StoryPlayConfig } from '../story-play-config.types.js';
import type { Tx } from '@offscreen/db';

const { creationReplays } = createStoryTransactionServices();

export type StartState =
  | { readonly state: 'not_found' }
  | {
      readonly state: 'being_started' | 'failed' | 'playable';
      readonly storyId: string;
      readonly step?: StepState;
    };

/** SP-92: the tools the attempt's committed call records show, in the order they were recorded. */
async function recordedCalls(tx: Tx, attemptId: string): Promise<string[]> {
  const rows = await tx
    .select({ tool: storyToolCall.tool })
    .from(storyToolCall)
    .where(
      and(
        eq(storyToolCall.attemptId, attemptId),
        ne(storyToolCall.state, 'not_invoked'),
      ),
    )
    .orderBy(asc(storyToolCall.sequence));
  return rows.map((r) => r.tool);
}

/** A step's state from its latest attempt (SP-18, SP-46); published or absent is not shown. */
export async function stepStateOf(
  tx: Tx,
  config: StoryPlayConfig,
  step: { kind: StepKind; mode: Mode },
  attempt: StoryAttemptRow,
): Promise<StepState | undefined> {
  switch (attempt.state) {
    case 'published':
      return undefined;
    case 'failed':
    case 'fenced':
      // Fencing is a cancellation: the attempt reads as failed with reason `cancelled` (SP-85).
      return {
        state: 'failed',
        reason:
          FAILURE_REASONS.find((r) => r === attempt.failureReason) ??
          'cancelled',
        retry: {
          attemptId: attempt.id,
          maximum: config.policy[step.kind][step.mode].cap,
        },
      };
    default:
      return {
        state: 'writing',
        activity: activityOf(await recordedCalls(tx, attempt.id)),
      };
  }
}

async function stateIn(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  clientKey: string,
): Promise<StartState> {
  const creation = await creationReplays.read(tx, actor, clientKey);
  if (
    creation.kind !== 'replayed' ||
    !(await mayPlay(tx, actor, creation.storyId))
  ) {
    return { state: 'not_found' };
  }
  const { storyId } = creation;
  const step = await openingStep(tx, storyId);
  if (step === undefined) {
    return { state: 'playable', storyId };
  }
  const attempt = await latestAttempt(tx, step.id);
  const shown =
    attempt === undefined
      ? undefined
      : await stepStateOf(
          tx,
          config,
          { kind: 'opening', mode: await storyMode(tx, storyId) },
          attempt,
        );
  if (shown === undefined) {
    return { state: 'playable', storyId };
  }
  return {
    state: shown.state === 'writing' ? 'being_started' : shown.state,
    storyId,
    step: shown,
  };
}

export function readStart(
  config: StoryPlayConfig,
  actor: Actor,
  clientKey: string,
): Promise<StartState> {
  return config.db.transaction((tx) => stateIn(tx, config, actor, clientKey));
}
