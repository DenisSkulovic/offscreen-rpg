import { readCreation } from '@offscreen/stories';
import {
  latestAttempt,
  mayPlay,
  openingStep,
  storyMode,
  type StoryAttemptRow,
} from './story.js';
import { activityOf } from '../schemas/proposal.js';
import { FAILURE_REASONS, type StepState } from '../schemas/shapes.js';
import type { Actor, Mode, StepKind, StoryPlayConfig, Tx } from './shared.js';

export type StartState =
  | { readonly state: 'not_found' }
  | {
      readonly state: 'being_started' | 'failed' | 'held' | 'playable';
      readonly storyId: string;
      readonly step?: StepState;
    };

/** A step's state from its latest attempt (SP-18, SP-46); published or absent is not shown. */
export function stepStateOf(
  config: StoryPlayConfig,
  step: { kind: StepKind; mode: Mode },
  attempt: StoryAttemptRow,
): StepState | undefined {
  switch (attempt.state) {
    case 'published':
      return undefined;
    case 'held':
      return { state: 'held' };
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
      return { state: 'writing', activity: activityOf([]) };
  }
}

async function stateIn(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  clientKey: string,
): Promise<StartState> {
  const creation = await readCreation(tx, actor, clientKey);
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
      : stepStateOf(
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
