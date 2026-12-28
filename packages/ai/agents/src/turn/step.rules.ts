// The turn's pure decisions on one step's observation: what an unsuccessful step means, whether a
// batch of proposed calls is admitted (AGT-9 to AGT-13) and what an answer means (AGT-26 to AGT-30).
import { jsonBytes } from '../canonical-json.mapper.js';
import { utf8Bytes } from '../context/model-context.rules.js';
import type { Terminal } from '../definition/definition.types.js';
import type { TurnCode } from './outcome.types.js';
import type { Rejection } from '../context/context.types.js';
import type { ProposedCall, StepObservation } from '../ports/ports.types.js';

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
    toolName.length > 0 &&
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

/** A refusal that the model is told of; the turn goes on. */
export type Correctable =
  'tool-not-offered' | 'call-id-repeated' | 'too-many-calls' | 'tool-limit';
export type BatchRefusal = 'invalid-proposal' | Correctable | undefined;

/** The places of the calls whose id was used before them (AGT-11). */
export function findRepeated(
  calls: readonly ProposedCall[],
  seen: ReadonlySet<string>,
): number[] {
  const ids = calls.map((call) => call.toolCallId);
  return ids.flatMap((id, i) =>
    seen.has(id) || ids.indexOf(id) < i ? [i] : [],
  );
}

/** The places of the calls of a tool that was not offered (AGT-9). */
export const findUnoffered = (
  calls: readonly ProposedCall[],
  exposure: readonly string[],
): number[] =>
  calls.flatMap((call, i) => (exposure.includes(call.toolName) ? [] : [i]));

/** Why a proposed batch is refused whole, or undefined when it is admitted. */
export function batchRefusal(
  calls: unknown,
  context: BatchContext,
): BatchRefusal {
  if (context.exposure.length === 0 || !wellFormedBatch(calls, context)) {
    return 'invalid-proposal';
  }
  if (findRepeated(calls, context.seenCallIds).length > 0) {
    return 'call-id-repeated';
  }
  if (findUnoffered(calls, context.exposure).length > 0) {
    return 'tool-not-offered';
  }
  if (calls.length > context.maxCallsPerStep) {
    return 'too-many-calls';
  }
  return calls.length > context.attemptsLeft ? 'tool-limit' : undefined;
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

const LIMIT_REFUSALS = [
  'generation-limit',
  'capacity-limit',
  'context-limit',
] as const satisfies readonly TurnCode[];

/** The turn code of rejected messages (AGT-22, AGT-24). */
export const rejected = (reason: Rejection): TurnCode =>
  reason === 'limit' ? 'context-limit' : 'context-incompatible';

/** The turn code of an unsuccessful step (AGT-7, AGT-87 to AGT-89). */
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
