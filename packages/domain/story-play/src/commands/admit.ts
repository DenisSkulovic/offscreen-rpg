import { randomUUID } from 'node:crypto';
import { checkFeature, checkQuota } from '@offscreen/entitlements';
import {
  lockPayer,
  openOperation,
  type FinanceLock,
} from '@offscreen/usage/composition';
import { storyAttempt } from '../db/tables/progression.js';
import {
  Refused,
  refuse,
  type Actor,
  type Mode,
  type StepKind,
  type StoryPlayConfig,
  type Tx,
} from './shared.js';

/** What a funded command body runs with. */
export interface Funded {
  readonly tx: Tx;
  readonly fin: FinanceLock;
  readonly config: StoryPlayConfig;
  readonly actor: Actor;
}

/** SP-36, SP-37: Usage's refusals that a participant meets; any other reason is a defect. */
const USAGE_REFUSALS = new Map<
  string,
  'allowance_used_up' | 'writing_unavailable' | 'writer_busy'
>([
  ['account_limit_exceeded', 'allowance_used_up'],
  ['platform_limit_exceeded', 'writing_unavailable'],
  ['payer_missing', 'writing_unavailable'],
  ['payer_disabled', 'writing_unavailable'],
  ['live_busy', 'writer_busy'],
]);

/** SP-122: a mode is offered only if configured, and scripted only in development. */
export function requireModeOffered(config: StoryPlayConfig, mode: Mode): void {
  const offered =
    config.modes.includes(mode) &&
    (mode === 'live' || config.deployment === 'development');
  if (!offered) {
    throw new Refused(refuse('mode_unavailable'));
  }
}

/**
 * Steps 4 and 5: the cap is the policy's, read at call time; an echoed maximum below it is
 * refused with the current one; a live step needs the feature and a daily step left (SP-34, SP-35).
 */
export async function requireAdmissible(
  tx: Tx,
  config: StoryPlayConfig,
  actor: Actor,
  step: { kind: StepKind; mode: Mode; maximum: string },
): Promise<bigint> {
  const cap = config.policy[step.kind][step.mode].cap;
  if (BigInt(step.maximum) < BigInt(cap)) {
    throw new Refused({ refused: 'maximum_changed', maximum: cap });
  }
  if (step.mode === 'live') {
    const lookup = { userId: actor.userId, feature: 'live_writing' };
    const held = await checkFeature(tx, lookup);
    if (held.status !== 'held') {
      throw new Refused(refuse('live_writing_unavailable'));
    }
    const quota = await checkQuota(tx, {
      userId: actor.userId,
      feature: 'daily_steps',
    });
    if (quota.status === 'denied' && quota.reason === 'quota_exhausted') {
      throw new Refused({
        refused: 'daily_steps_used_up',
        until: quota.dayEndsAt,
      });
    }
    if (quota.status === 'denied' && quota.reason === 'feature_not_held') {
      throw new Refused(refuse('live_writing_unavailable'));
    }
    if (quota.status !== 'within') {
      throw new Error(`daily steps could not be checked: ${quota.reason}`);
    }
  }
  return BigInt(cap);
}

/**
 * Step 6 (after the step row): the attempt and its Usage operation. The operation is opened
 * first because the attempt references it; both are in the one finance transaction.
 */
export async function admitAttempt(
  funded: Funded,
  input: {
    readonly stepId: string;
    readonly storyId: string;
    readonly number: number;
    readonly kind: StepKind;
    readonly mode: Mode;
    readonly cap: bigint;
  },
): Promise<string> {
  const { tx, fin, config, actor } = funded;
  const policy = config.policy[input.kind][input.mode];
  const attemptId = randomUUID();
  const deadline = new Date(config.clock().getTime() + policy.deadlineMs);
  const payer = await lockPayer(tx, fin, actor.userId);
  if (payer.status === 'denied') {
    if (payer.reason === 'payer_missing' || payer.reason === 'payer_disabled') {
      throw new Refused(refuse('writing_unavailable'));
    }
    throw new Error(`Usage refused the payer: ${payer.reason}`);
  }
  const opened = await openOperation(tx, fin, {
    taskKey: `story-play:attempt:${attemptId}`,
    mode: input.mode,
    accountId: payer.accountId,
    capMicrousd: input.cap,
    maxAttempts: policy.steps,
    // L5: the operation outlives a late start by the work deadline (SP-110).
    deadline: new Date(deadline.getTime() + policy.deadlineMs).toISOString(),
    actorId: actor.userId,
    purpose: 'story-step',
    storyId: input.storyId,
  });
  if (opened.status === 'denied') {
    const code = USAGE_REFUSALS.get(opened.reason);
    if (code === undefined) {
      throw new Error(`Usage refused the operation: ${opened.reason}`);
    }
    throw new Refused(refuse(code));
  }
  if (opened.status !== 'opened') {
    throw new Error(`unexpected operation outcome: ${opened.status}`);
  }
  await tx.insert(storyAttempt).values({
    id: attemptId,
    stepId: input.stepId,
    number: input.number,
    state: 'admitted',
    actorId: actor.userId,
    operationId: opened.operationId,
    capMicrousd: Number(input.cap),
    startDeadline: deadline.toISOString(),
  });
  return attemptId;
}
