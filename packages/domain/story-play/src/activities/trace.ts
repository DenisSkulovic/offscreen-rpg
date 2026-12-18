// What one Activity execution says about itself, for optional tracing: fixed words, ids this
// system created and counts. Never input, result, error text or a free reason.
import { CancelledFailure } from '@temporalio/common';
import type { StepFacts } from '../writing/steps/step-facts.js';
import {
  fieldOf,
  kindOf,
  numberOf,
  openingSaid,
  reconcileSaid,
  recoveredSaid,
  textOf,
  type ActivityName,
  type Said,
} from './trace-result.js';
import type { ActivitySpanName, ActivityTrace } from './types.js';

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
function namedBy(input: unknown) {
  const stepId =
    textOf(fieldOf(fieldOf(input, 'request'), 'stepId')) ??
    textOf(fieldOf(input, 'stepId'));
  return {
    attemptId: textOf(fieldOf(input, 'attemptId')),
    step: stepId === undefined ? undefined : stepNumberFromId(stepId),
    try: numberOf(fieldOf(input, 'try')),
    toolName: textOf(fieldOf(fieldOf(input, 'call'), 'toolName')),
  };
}

/** What a returned result says; `undefined` means no span. */
function saidBy(activity: ActivityName, result: unknown): Said | undefined {
  switch (activity) {
    case 'bind':
    case 'generateStep':
      return { outcome: kindOf(result) };
    case 'invokeTool':
    case 'seal':
      return { outcome: kindOf(fieldOf(result, 'outcome')) };
    case 'recoverStep':
      return recoveredSaid(result);
    case 'releaseStep':
      return {
        outcome: kindOf(result) === 'released' ? 'ok' : 'unknown',
      };
    case 'closeFinance': {
      const kind = kindOf(result);
      return kind === 'held'
        ? {
            outcome: 'held',
            holdReason: textOf(fieldOf(result, 'reason')),
          }
        : { outcome: kind };
    }
    case 'publish': {
      const kind = kindOf(result);
      return { outcome: kind === 'blocked' ? 'held' : kind };
    }
    // Returns nothing, also when it did nothing: this says only that it returned.
    case 'abandon':
      return { outcome: 'completed' };
    case 'admitOpening':
      return openingSaid(result);
    case 'reconcile':
      return reconcileSaid(result);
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
    ...namedBy(input),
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
