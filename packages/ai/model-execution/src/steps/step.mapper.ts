import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import { turnWordingDigest } from '@offscreen/agents/turn-wording';
import type {
  ModelCallInput,
  ModelCallResult,
} from '../record/model-call.types.js';
import type { StepSource } from './step.types.js';

function isObservation(
  value: unknown,
  kind: unknown,
): value is StepObservation {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray(Reflect.get(value, 'responseMessages')) &&
    (kind === 'answer' ||
      (kind === 'proposals' && Array.isArray(Reflect.get(value, 'calls'))))
  );
}

/** A stored `answer` or `proposals` step body, as the model call kept it. */
function toObservation(json: string): StepObservation {
  const stored: unknown = JSON.parse(json);
  const kind: unknown =
    typeof stored === 'object' && stored !== null
      ? Reflect.get(stored, 'kind')
      : undefined;
  if (!isObservation(stored, kind)) {
    throw new Error('a stored step result is not an observation');
  }
  return stored;
}

/** A call's result as the turn's observation; none for a call proven unsent, which is sent again (MEX-81). */
export function toCallObservation(
  result: ModelCallResult,
): StepObservation | undefined {
  switch (result.kind) {
    case 'accepted':
      return toObservation(result.resultText);
    case 'failed':
      return { kind: 'failed', code: result.reason };
    case 'held':
      return { kind: 'unknown', code: 'held' };
    case 'released':
      return undefined;
  }
}

export function toCallInput(
  source: StepSource,
  request: TurnStepRequest,
): ModelCallInput {
  const { stepId } = request;
  return {
    operationId: source.operationId,
    execution: source.execution,
    ordinal: Number(stepId.slice(stepId.lastIndexOf('s') + 1)),
    scope: source.scope,
    admit: source.admit,
    route: source.route,
    ...(source.traceAttributes && {
      traceAttributes: source.traceAttributes,
    }),
    ...(source.preview && { preview: source.preview }),
    inputText: JSON.stringify({
      instructions: request.instructions,
      messages: request.messages,
      exposure: request.exposure,
    }),
    instructionIds: source.instructionIds,
    turnWording: turnWordingDigest(),
    deadline: new Date(request.remaining.deadlineAt),
    request: {
      maxOutputTokens: Math.min(
        source.maxOutputTokens,
        request.remaining.outputTokens,
      ),
      instructions: request.instructions,
      messages: [...request.messages],
      tools: source.toolsFor(request.exposure),
      abortSignal: source.signal,
    },
    quote: source.quote,
    prices: source.prices,
  };
}
