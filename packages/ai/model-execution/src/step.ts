import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import type { StepRequest } from '@offscreen/models/execution';
import { runModelCall } from './call.js';
import type {
  CallScope,
  ModelCallDeps,
  ModelCallInput,
  ModelCallResult,
} from './types.js';

/** A call proven unsent is sent again at most this often within one step (MEX-21). */
const MAX_UNSENT_RETRIES = 3;

type Tools = NonNullable<StepRequest['tools']>;

/** What the consumer fixes for the steps of one turn. */
interface StepSource extends Pick<
  ModelCallInput,
  | 'operationId'
  | 'execution'
  | 'scope'
  | 'admit'
  | 'route'
  | 'quote'
  | 'prices'
  | 'traceAttributes'
> {
  readonly scope: CallScope;
  /** The tools to offer for the names the turn exposes. */
  readonly toolsFor: (exposure: TurnStepRequest['exposure']) => Tools;
  readonly signal: AbortSignal;
  /** Called with the result of every call, for what only the consumer can do with it (previews, unused proposals). */
  readonly onResult?: (result: ModelCallResult) => Promise<void> | void;
}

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
function observationOf(json: string): StepObservation {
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

function callInput(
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
    inputText: JSON.stringify({
      instructions: request.instructions,
      messages: request.messages,
      exposure: request.exposure,
    }),
    deadline: new Date(request.remaining.deadlineAt),
    request: {
      maxOutputTokens: request.remaining.outputTokens,
      instructions: request.instructions,
      messages: [...request.messages],
      toolChoice: 'auto',
      tools: source.toolsFor(request.exposure),
      abortSignal: source.signal,
    },
    quote: source.quote,
    prices: source.prices,
  };
}

/**
 * MEX-21: the turn's step port. Each step is a funded call whose outcome is read back from the
 * database. A failed call becomes a failed observation, a held one an unknown observation, and
 * a call proven unsent is retried a bounded number of times. A throw is the consumer's to handle.
 */
export function generateStep(deps: ModelCallDeps, source: StepSource) {
  return async (request: TurnStepRequest): Promise<StepObservation> => {
    const input = callInput(source, request);
    for (let sends = 0; sends <= MAX_UNSENT_RETRIES; sends += 1) {
      const result = await runModelCall(deps, input);
      await source.onResult?.(result);
      switch (result.kind) {
        case 'accepted':
          return observationOf(result.resultText);
        case 'failed':
          return { kind: 'failed', code: result.reason };
        case 'held':
          return { kind: 'unknown', code: 'held' };
        case 'released':
          break;
      }
    }
    await source.onResult?.({ kind: 'failed', reason: 'model_failure' });
    return { kind: 'failed', code: 'unsent' };
  };
}
