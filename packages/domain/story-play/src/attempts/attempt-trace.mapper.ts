import type { AttemptView } from '@offscreen/usage/composition';
import { z } from 'zod';
import type {
  AttemptRecord,
  CallTime,
  EndedTurn,
  RefusedCall,
} from '../story/attempt-end.types.js';
import { pinnedCaptureSchema } from '../story/stored.schema.js';
import { toSentAttributes } from './attempt-inputs.mapper.js';
import {
  STOP_REASONS,
  TOOL_CODES,
  TOOLS,
  toLabel,
} from './attempt-trace.rules.js';
import type {
  BookedNames,
  ModelCallRecord,
  ToolCallRecord,
  TracedRecords,
} from './attempt-trace.types.js';

type Span = Omit<AttemptRecord, 'children'>;

/** A call that ran has the key `<turn>:e<ordinal>`; one that never ran, its place in an answer. */
const RAN = /:e(\d+)$/;

/** One ended attempt as a tree: the attempt, its model calls, the tool calls that ran, those refused (SP-481). */
export function toAttemptTrace(
  records: TracedRecords,
  names: BookedNames,
): AttemptRecord {
  const { attempt, operation } = records.ended;
  const { turn } = records.ending;
  const ran = records.toolCalls.filter((call) => RAN.test(call.effectKey));
  const children = [
    ...records.modelCalls.map((call) =>
      toModelCallSpan(
        call,
        operation.attempts.find((a) => a.attemptId === call.usageAttemptId),
        names,
      ),
    ),
    ...ran.map((call) => toToolCallSpan(call, turn?.callTimes)),
    ...(turn?.refused ?? []).map(toRefusedCallSpan),
  ];
  const ids = {
    'session.id': attempt.storyId,
    'offscreen.story.attempt.id': attempt.id,
  };
  const identify = (span: Span): Span => ({
    ...span,
    attributes: { ...ids, ...span.attributes },
  });
  return {
    ...identify(toAttemptSpan(records, ran.length)),
    children: children.map(identify),
  };
}

function toAttemptSpan(
  { ended, modelCalls, toolCalls, ending }: TracedRecords,
  ran: number,
): Span {
  const { attempt, step, operation } = ended;
  const { turn } = ending;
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
      'offscreen.story.turn.code': turn?.turnCode,
      'offscreen.story.model_calls': modelCalls.length,
      'offscreen.story.tool_calls': ran,
      'offscreen.story.refused_calls': turn?.refused.length,
      'offscreen.story.never_run_calls': turn && countNeverRun(toolCalls, turn),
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
      ...toSentAttributes(call.inputs, names),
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

function toToolCallSpan(
  call: ToolCallRecord,
  times: readonly CallTime[] | undefined,
): Span {
  const ordinal = Number(RAN.exec(call.effectKey)?.[1]);
  const time = times?.find((timed) => timed.ordinal === ordinal);
  // A read that was stopped is recorded like one that was done, so what the turn was told goes first.
  const outcome = time?.outcome ?? call.outcome ?? 'unknown';
  return {
    name: 'tool call',
    ...(time === undefined
      ? toTimes(call.recordedAt, null)
      : { startedAtMs: time.startedAtMs, endedAtMs: time.endedAtMs }),
    failed: outcome !== 'ok',
    attributes: {
      'tool.name': toLabel(TOOLS, call.tool, 'unknown'),
      'offscreen.tool.state': call.state,
      'offscreen.tool.outcome': outcome,
      'offscreen.tool.code': toLabel(TOOL_CODES, call.code, 'other'),
      'offscreen.tool.ordinal': ordinal,
      'offscreen.tool.result_size': call.resultSize,
    },
  };
}

function toRefusedCallSpan({ ordinal, tool, code, atMs }: RefusedCall): Span {
  return {
    name: 'tool call',
    startedAtMs: atMs,
    endedAtMs: atMs,
    failed: true,
    attributes: {
      'tool.name': toLabel(TOOLS, tool, 'unknown'),
      'offscreen.tool.state': 'not_invoked',
      'offscreen.tool.outcome': 'recoverable',
      'offscreen.tool.code': toLabel(TOOL_CODES, code, 'other'),
      'offscreen.tool.ordinal': ordinal,
    },
  };
}

/**
 * The calls that never ran and were not refused (SP-486). Those of an answer that was not used are
 * recorded before the end, those of the turn after it, and a repeated end finds both.
 */
function countNeverRun(
  toolCalls: readonly ToolCallRecord[],
  { unrun, refused }: EndedTurn,
): number {
  const keys = [...toolCalls, ...unrun].map(({ effectKey }) => effectKey);
  const neverRan = new Set(keys.filter((key) => !RAN.test(key)));
  return neverRan.size - refused.length;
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
