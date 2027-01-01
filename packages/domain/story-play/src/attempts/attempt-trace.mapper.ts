import type { AttemptView } from '@offscreen/usage/composition';
import { z } from 'zod';
import type { AttemptRecord } from '../story/attempt-end.types.js';
import { pinnedCaptureSchema } from '../story/stored.schema.js';
import { STOP_REASONS, toLabel } from './attempt-trace.rules.js';
import type {
  BookedNames,
  ModelCallRecord,
  TracedRecords,
} from './attempt-trace.types.js';

type Span = Omit<AttemptRecord, 'children'>;

/** One ended attempt as a tree: the attempt and its model calls (SP-481). */
export function toAttemptTrace(
  records: TracedRecords,
  names: BookedNames,
): AttemptRecord {
  const { attempt, operation } = records.ended;
  const children = records.modelCalls.map((call) =>
    toModelCallSpan(
      call,
      operation.attempts.find((a) => a.attemptId === call.usageAttemptId),
      names,
    ),
  );
  const ids = {
    'session.id': attempt.storyId,
    'offscreen.story.attempt.id': attempt.id,
  };
  const identify = (span: Span): Span => ({
    ...span,
    attributes: { ...ids, ...span.attributes },
  });
  return {
    ...identify(toAttemptSpan(records)),
    children: children.map(identify),
  };
}

function toAttemptSpan({ ended, modelCalls, ending }: TracedRecords): Span {
  const { attempt, step, operation } = ended;
  const capture = pinnedCaptureSchema.safeParse(step.capture);
  return {
    name: 'storyteller attempt',
    ...toTimes(attempt.startedAt ?? attempt.createdAt, attempt.updatedAt),
    failed: ending.outcome === 'failed',
    attributes: {
      'offscreen.story.step.id': step.id,
      'offscreen.story.step.kind': step.kind,
      'offscreen.story.mode': operation.mode,
      'offscreen.story.attempt.number': attempt.number,
      'offscreen.story.attempt.outcome': ending.outcome,
      'offscreen.story.attempt.reason': ending.reason,
      'offscreen.story.model_calls': modelCalls.length,
      // The capture is JSON, so nothing but this check says that it holds an id.
      'offscreen.input.profile': z
        .uuid()
        .safeParse(capture.data?.profile.revisionId).data,
    },
  };
}

/** `booked` is its attempt in Usage; a call refused at its reservation has none. */
function toModelCallSpan(
  call: ModelCallRecord,
  booked: AttemptView | undefined,
  names: BookedNames,
): Span {
  return {
    name: 'model call',
    // When a call was settled from Usage's record says nothing of how long it took.
    ...toTimes(
      booked?.authorizedAt ?? call.recordedAt,
      call.settledFromRecord ? null : booked?.endedAt,
    ),
    failed: call.state !== 'accepted',
    attributes: {
      ...(booked && toBookedAttributes(booked, names)),
      ...toTokenAttributes(call.tokens),
      'offscreen.model_call.state': call.state,
      'offscreen.model_call.stop_reason': toLabel(
        STOP_REASONS,
        call.stopReason,
        'other',
      ),
      'offscreen.model_call.ordinal': call.ordinal,
      'offscreen.model_call.try': call.try,
    },
  };
}

function toBookedAttributes(
  { item, provider, costMicrousd, costBasis }: AttemptView,
  { models, suppliers }: BookedNames,
): Span['attributes'] {
  return {
    'llm.model_name': toLabel(models, item, 'other'),
    'llm.provider': toLabel(suppliers, provider, 'other'),
    'offscreen.usage.cost_microusd':
      costMicrousd === null ? undefined : Number(costMicrousd),
    'offscreen.usage.cost_basis': costBasis ?? undefined,
  };
}

function toTokenAttributes({
  input,
  output,
  cachedInput,
  reasoning,
}: ModelCallRecord['tokens']): Span['attributes'] {
  return {
    'llm.token_count.prompt': input,
    'llm.token_count.completion': output,
    'llm.token_count.total':
      input === undefined || output === undefined ? undefined : input + output,
    'llm.token_count.prompt_details.cache_read': cachedInput,
    'llm.token_count.completion_details.reasoning': reasoning,
  };
}

/** From the one to the other, and never to before the start: the two may come from different clocks (SP-482). */
function toTimes(
  start: string,
  end: string | null | undefined,
): Pick<Span, 'startedAtMs' | 'endedAtMs'> {
  const startedAtMs = Date.parse(start);
  const ended = end == null ? startedAtMs : Date.parse(end);
  return { startedAtMs, endedAtMs: Math.max(startedAtMs, ended) };
}
