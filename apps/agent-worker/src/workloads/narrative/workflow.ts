/**
 * Fixed story-execution fixture Workflow. Workflow-safe and deterministic: no Node, network,
 * DB or server runtime imports (type-only server imports are erased). Passes only
 * operationId/missionId and the exact refs returned by the previous Activity.
 * No continue-as-new, reset, cron, child workflow or timers.
 */
import { parseStart } from '@offscreen/story-execution/contracts';
import type {
  Activities,
  ActivityName,
  PresentedRef,
  PublicationReceipt,
} from '@offscreen/story-execution/server';
import {
  ActivityFailure,
  ApplicationFailure,
  proxyActivities,
  type ActivityOptions,
} from '@temporalio/workflow';
import {
  ACTIVITY_IDS,
  CLASSIFIED_TERMINAL,
  boundsFor,
} from './activity-contract.js';

type FreezeStatus = Parameters<Activities['freezeTerminal']>[2];
type NonSuccess =
  (typeof CLASSIFIED_TERMINAL)[keyof typeof CLASSIFIED_TERMINAL];

export type StoryExecutionResult =
  | Readonly<{ status: 'published'; receipt: PublicationReceipt }>
  | Readonly<{ status: NonSuccess }>;

function options(name: ActivityName): ActivityOptions {
  const b = boundsFor(name);
  return {
    activityId: ACTIVITY_IDS[name],
    startToCloseTimeout: b.startToCloseTimeout,
    scheduleToCloseTimeout: b.scheduleToCloseTimeout,
    retry: { ...b.retry },
  };
}

const { gate } = proxyActivities<Pick<Activities, 'gate'>>(options('gate'));
const { prepare } = proxyActivities<Pick<Activities, 'prepare'>>(
  options('prepare'),
);
const { read } = proxyActivities<Pick<Activities, 'read'>>(options('read'));
const { stage } = proxyActivities<Pick<Activities, 'stage'>>(options('stage'));
const { freezeTerminal } = proxyActivities<Pick<Activities, 'freezeTerminal'>>(
  options('freezeTerminal'),
);
const { buildBody } = proxyActivities<Pick<Activities, 'buildBody'>>(
  options('buildBody'),
);
const { seal } = proxyActivities<Pick<Activities, 'seal'>>(options('seal'));
const { saveResult } = proxyActivities<Pick<Activities, 'saveResult'>>(
  options('saveResult'),
);
const { publish } = proxyActivities<Pick<Activities, 'publish'>>(
  options('publish'),
);

/**
 * Exact current ActivityFailure for `name` whose cause is a known nonretryable classified
 * ApplicationFailure; anything else (timeout, cancellation, unknown, other step) is null.
 */
function classify(error: unknown, name: 'read' | 'stage'): NonSuccess | null {
  if (!(error instanceof ActivityFailure)) return null;
  if (error.activityType !== name) return null;
  if (error.activityId !== ACTIVITY_IDS[name]) return null;
  const cause = error.cause;
  if (!(cause instanceof ApplicationFailure)) return null;
  if (cause.nonRetryable !== true) return null;
  const type = cause.type;
  if (typeof type !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(CLASSIFIED_TERMINAL, type)) {
    return null;
  }
  return CLASSIFIED_TERMINAL[type as keyof typeof CLASSIFIED_TERMINAL];
}

export async function storyExecutionFixtureV1(
  raw: unknown,
): Promise<StoryExecutionResult> {
  const start = parseStart(raw);
  if (start === null) {
    throw ApplicationFailure.nonRetryable('invalid-start', 'D6:invalid-input');
  }
  const gated = await gate({ operationId: start[1], missionId: start[2] });
  const prepared = await prepare(gated);

  const presented: PresentedRef[] = [];
  let failed: NonSuccess | null = null;
  try {
    presented.push(await read(prepared));
  } catch (error) {
    failed = classify(error, 'read');
    if (failed === null) throw error;
  }
  if (failed === null) {
    try {
      presented.push(await stage(prepared, presented[0] as PresentedRef));
    } catch (error) {
      failed = classify(error, 'stage');
      if (failed === null) throw error;
    }
  }
  if (failed !== null) {
    // Refusal here propagates: no result is invented; the reconciler holds.
    await freezeTerminal(prepared, presented, failed as FreezeStatus);
    return { status: failed };
  }

  const delivery = await freezeTerminal(
    prepared,
    presented,
    'completed' as FreezeStatus,
  );
  const body = await buildBody(delivery);
  const sealed = await seal(body);
  const result = await saveResult(sealed);
  const receipt = await publish(result);
  return { status: 'published', receipt };
}
