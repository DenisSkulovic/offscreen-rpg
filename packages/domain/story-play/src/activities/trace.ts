// What one Activity execution says about itself, for optional tracing: fixed words, ids this
// system created and counts. Never input, result, error text or a free reason.
import { CancelledFailure } from '@temporalio/common';
import type { StepObservation } from '@offscreen/agents/turn';
import type { OpeningAdvanceResult } from '../commands/continue-opening.js';
import type { ReconcileReport } from '../execution/recovery/reconcile.js';
import type { ClosedAttempt } from '../writing/attempts/close.js';
import type { PublishedAttempt } from '../publication/publish-attempt.js';
import type { RecoveredStep } from '../writing/steps/recover.js';
import type { ReleasedStep } from '../writing/steps/release.js';
import type { StepFacts } from '../writing/steps/step-facts.js';
import type {
  ActivitySpanName,
  ActivityTrace,
  BoundMission,
  StoryPlayActivities,
  ToolActivityResult,
} from './types.js';

type ActivityName = keyof StoryPlayActivities;

const SPAN_BY_ACTIVITY: Record<ActivityName, ActivitySpanName | undefined> = {
  bind: 'story.bind',
  abandon: 'story.abandon',
  generateStep: 'story.generate',
  invokeTool: 'story.tool',
  seal: 'story.seal',
  recoverStep: 'story.recover',
  releaseStep: 'story.release',
  recordNotInvoked: undefined,
  closeFinance: 'story.close',
  publish: 'story.publish',
  admitOpening: 'story.opening',
  reconcile: 'story.reconcile',
};

/** Step ids are `<turnId>:s<n>`. */
export function stepNumberFromId(stepId: string): number | undefined {
  const matched = /:s(\d+)$/.exec(stepId);
  return matched === null ? undefined : Number(matched[1]);
}

/** The fields of an Activity input that name the attempt, step, try and tool. */
interface NamedInput {
  readonly attemptId?: string;
  readonly stepId?: string;
  readonly request?: { readonly stepId: string };
  readonly try?: number;
  readonly call?: { readonly toolName: string };
}

function namedBy(input: NamedInput | undefined) {
  const stepId = input?.request?.stepId ?? input?.stepId;
  return {
    attemptId: input?.attemptId,
    step: stepId === undefined ? undefined : stepNumberFromId(stepId),
    try: input?.try,
    toolName: input?.call?.toolName,
  };
}

type Said = Pick<ActivityTrace, 'outcome'> &
  Partial<Pick<ActivityTrace, 'failed' | 'attemptId' | 'try' | 'holdReason'>>;

/** What a returned result says; `undefined` means no span. */
function saidBy(activity: ActivityName, result: unknown): Said | undefined {
  switch (activity) {
    case 'bind':
      return { outcome: (result as BoundMission).kind };
    case 'generateStep':
      return { outcome: (result as StepObservation).kind };
    case 'invokeTool':
    case 'seal':
      return { outcome: (result as ToolActivityResult).outcome.kind };
    case 'recoverStep': {
      const step = result as RecoveredStep;
      if (step.kind === 'absent') {
        return { outcome: 'completed' };
      }
      const outcome = {
        unsent: 'completed',
        unknown: 'unknown',
        'content-erased': 'failed',
        terminal: step.kind === 'terminal' ? step.status : 'unknown',
      }[step.kind];
      return { outcome, try: step.try };
    }
    case 'releaseStep':
      return {
        outcome:
          (result as ReleasedStep).kind === 'released' ? 'ok' : 'unknown',
      };
    case 'closeFinance': {
      const closed = result as ClosedAttempt;
      return closed.kind === 'held'
        ? { outcome: 'held', holdReason: closed.reason }
        : { outcome: closed.kind };
    }
    case 'publish': {
      const { kind } = result as PublishedAttempt;
      return { outcome: kind === 'blocked' ? 'held' : kind };
    }
    // Returns nothing, also when it did nothing: this says only that it returned.
    case 'abandon':
      return { outcome: 'completed' };
    case 'admitOpening': {
      const opening = result as OpeningAdvanceResult;
      if (opening.status === 'admitted' || opening.status === 'exists') {
        return { outcome: 'completed', attemptId: opening.attemptId };
      }
      if (opening.status === 'blocked') {
        return { outcome: 'held' };
      }
      return {
        outcome: opening.status === 'refused' ? 'refused' : 'completed',
      };
    }
    case 'reconcile': {
      const { failed, ...changes } = result as ReconcileReport;
      if (Object.values(changes).some((count) => count > 0)) {
        return { outcome: 'completed' };
      }
      return failed > 0 ? { outcome: 'failed', failed: true } : undefined;
    }
    case 'recordNotInvoked':
      return undefined;
  }
}

/** Only `recoverStep` just reads; any other thrown Activity may have written something. */
function saidByThrow(activity: ActivityName, error: unknown): Said {
  if (error instanceof CancelledFailure) {
    return { outcome: 'cancelled', failed: true };
  }
  return {
    outcome: activity === 'recoverStep' ? 'failed' : 'unknown',
    failed: true,
  };
}

export function activityTraceFrom(
  activity: ActivityName,
  input: unknown,
  ended:
    | { readonly kind: 'returned'; readonly result: unknown }
    | { readonly kind: 'thrown'; readonly error: unknown },
  times: { readonly startedAtMs: number; readonly endedAtMs: number },
  stepFacts?: StepFacts,
): ActivityTrace | undefined {
  const span = SPAN_BY_ACTIVITY[activity];
  const said =
    ended.kind === 'returned'
      ? saidBy(activity, ended.result)
      : saidByThrow(activity, ended.error);
  if (span === undefined || said === undefined) {
    return undefined;
  }
  return {
    span,
    ...times,
    failed: false,
    ...namedBy(input as NamedInput | undefined),
    ...said,
    // Copied field by field: a late provider callback changes nothing already emitted.
    modelName: stepFacts?.modelName,
    transport: stepFacts?.transport,
    dispatch: stepFacts?.dispatch,
    settlement: stepFacts?.settlement,
    inputTokens: stepFacts?.inputTokens,
    outputTokens: stepFacts?.outputTokens,
    costUsd: stepFacts?.costUsd,
  };
}

/** One trace in the vocabulary of `storyTraceVocabulary`, as the Worker's tracer records it. */
export interface TraceRecord {
  readonly name: ActivitySpanName;
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly failed: boolean;
  readonly attributes: Readonly<Record<string, string | number | undefined>>;
}

/** `observed` says what was seen of the send, not that the money cleared. */
function coverageOf(trace: ActivityTrace): 'partial' | 'observed' {
  const partial =
    trace.dispatch === 'unknown' ||
    trace.settlement === 'unacknowledged' ||
    (trace.dispatch === 'sent' && trace.settlement === undefined);
  return partial ? 'partial' : 'observed';
}

/**
 * The trace in OpenInference attribute keys. The attempt is also the session, so a trace viewer
 * groups an attempt's spans. Generation facts appear only on `story.generate`, and a cost only
 * when the settlement is compatible.
 */
export function traceRecordOf(trace: ActivityTrace): TraceRecord {
  const generation =
    trace.span === 'story.generate'
      ? {
          'llm.model_name': trace.modelName,
          'llm.token_count.prompt': trace.inputTokens,
          'llm.token_count.completion': trace.outputTokens,
          'offscreen.transport': trace.transport,
          'offscreen.dispatch': trace.dispatch,
          'offscreen.settlement': trace.settlement,
          'offscreen.cost_usd':
            trace.settlement === 'compatible' ? trace.costUsd : undefined,
          'offscreen.coverage': coverageOf(trace),
        }
      : {};
  return {
    name: trace.span,
    startedAtMs: trace.startedAtMs,
    endedAtMs: trace.endedAtMs,
    failed: trace.failed,
    attributes: {
      'offscreen.attempt_id': trace.attemptId,
      'session.id': trace.attemptId,
      'offscreen.step_ordinal': trace.step,
      'offscreen.try': trace.try,
      'offscreen.outcome': trace.outcome,
      'tool.name': trace.toolName,
      'offscreen.hold_reason': trace.holdReason,
      ...generation,
    },
  };
}
