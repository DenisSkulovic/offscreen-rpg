// The turn's pure decisions on one step's observation: what an unsuccessful step means, whether a
// batch of proposed calls is admitted (AGT-9 to AGT-13) and what an answer means (AGT-26 to AGT-30).
import { jsonText } from '../canonical-json.js';
import { utf8Bytes } from '../context/model-context.js';
import type { Terminal } from '../composition/definition.js';
import type { TurnCode } from './outcome.js';
import type { Rejection } from '../context/response.js';
import type { ProposedCall, StepObservation, TurnPorts } from './ports.js';

/** Serialized bytes of a JSON value, or undefined when it is not JSON. */
export function jsonBytes(value: unknown): number | undefined {
  try {
    const text = jsonText(value);
    return text === undefined ? undefined : utf8Bytes(text);
  } catch {
    return undefined;
  }
}

type CallBounds = Readonly<{
  maxCallsPerStep: number;
  maxIdBytes: number;
  maxInputBytes: number;
}>;

function wellFormedCall(call: unknown, bounds: CallBounds): boolean {
  const { toolCallId, toolName, input } = (call ?? {}) as Partial<ProposedCall>;
  const bytes = jsonBytes(input);
  return (
    typeof toolCallId === 'string' &&
    toolCallId.length > 0 &&
    utf8Bytes(toolCallId) <= bounds.maxIdBytes &&
    typeof toolName === 'string' &&
    bytes !== undefined &&
    bytes <= bounds.maxInputBytes
  );
}

function wellFormedBatch(
  calls: unknown,
  bounds: CallBounds,
): calls is readonly ProposedCall[] {
  return (
    Array.isArray(calls) &&
    calls.length > 0 &&
    calls.length <= bounds.maxCallsPerStep &&
    calls.every((call) => wellFormedCall(call, bounds))
  );
}

export type BatchContext = CallBounds &
  Readonly<{
    exposure: readonly string[];
    seenCallIds: ReadonlySet<string>;
    /** How many more tool attempts this step may reserve. */
    attemptsLeft: number;
  }>;

/** Why a proposed batch is refused whole, or undefined when it is admitted. */
export function batchRefusal(
  calls: unknown,
  context: BatchContext,
): TurnCode | undefined {
  if (!wellFormedBatch(calls, context)) {
    return 'invalid-proposal';
  }
  const ids = calls.map((call) => call.toolCallId);
  if (
    new Set(ids).size < ids.length ||
    ids.some((id) => context.seenCallIds.has(id))
  ) {
    return 'duplicate-conflict';
  }
  if (calls.some((call) => !context.exposure.includes(call.toolName))) {
    return 'invalid-proposal';
  }
  return ids.length > context.attemptsLeft ? 'tool-limit' : undefined;
}

/** What an answer does: ends the turn with its text or object, joins and continues, or is invalid. */
export function answerMeaning(
  terminal: Terminal,
  final: boolean,
  { text, object }: Readonly<{ text?: unknown; object?: unknown }>,
): 'text' | 'object' | 'continue' | 'invalid' {
  const hasText = typeof text === 'string' && text.trim().length > 0;
  const textOnly = hasText && object === undefined;
  if (terminal === 'text') {
    return textOnly ? 'text' : 'invalid';
  }
  if (!final) {
    return textOnly ? 'continue' : 'invalid';
  }
  return terminal === 'object' && object !== undefined && !hasText
    ? 'object'
    : 'invalid';
}

/** The turn code of an unsuccessful step (AGT-6, AGT-7) or of rejected messages (AGT-22, AGT-24). */
const LIMIT_REFUSALS = [
  'generation-limit',
  'capacity-limit',
  'context-limit',
] as const satisfies readonly TurnCode[];
export const rejected = (reason: Rejection): TurnCode =>
  reason === 'limit' ? 'context-limit' : 'context-incompatible';

export function unsuccessful(
  observed: Exclude<StepObservation, { kind: 'answer' | 'proposals' }>,
): TurnCode {
  switch (observed.kind) {
    case 'cancelled':
      return 'cancelled';
    case 'unknown':
      return 'generation-unresolved';
    case 'refused':
      return (
        LIMIT_REFUSALS.find((code) => code === observed.code) ??
        'generation-failed'
      );
    case 'failed':
      return 'generation-failed';
  }
}

/** The instructions of a final step: finish now, by submitting when the terminal is a tool. */
export function finalInstructions(
  instructions: string,
  submission: string | undefined,
): string {
  const finishing =
    submission === undefined
      ? 'Produce the final result now from the known work. Do not call tools.'
      : `Submit the final result now from the known work by calling ${submission}. Call no other tool.`;
  return `${instructions}\n\n${finishing} State plainly what is incomplete.`;
}

/**
 * AGT-29, AGT-80: the results of a batch none of whose calls runs, each told to the consumer
 * first. Its report never changes the turn.
 */
export function refuseEach(
  ports: Pick<TurnPorts, 'callRefused'>,
  calls: readonly ProposedCall[],
  first: number,
  code: 'submission-not-alone',
): { readonly kind: 'recoverable'; readonly code: string }[] {
  return calls.map((call, i) => {
    try {
      ports.callRefused?.({
        ordinal: first + i,
        toolName: call.toolName,
        code,
      });
    } catch {
      // A consumer's failure is its own.
    }
    return { kind: 'recoverable', code };
  });
}
