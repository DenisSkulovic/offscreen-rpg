// The single completed step of the SDK, or its failure, as the structural native result.
import { APICallError, NoObjectGeneratedError } from 'ai';
import {
  costFromMetadata,
  laneContent,
  laneToolCalls,
  quantityFromUsage,
  tokensFromUsage,
} from './native.mapper.js';
import type { CompletedStep } from './provider-model.client.js';
import type { LaneNativeResult } from './step-result.types.js';
import type { StepRequest } from './step.types.js';
import type { ModelMessage } from 'ai';

type Mapped = LaneNativeResult<ModelMessage, unknown>;

export interface ReadStep {
  readonly step: CompletedStep | undefined;
  /** The stream's first error, if it had one. */
  readonly failure: unknown;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}

/** An object failure keeps its usage; a retryable API failure is transient. */
function toNativeFailure(error: unknown): Mapped {
  if (NoObjectGeneratedError.isInstance(error) && error.usage !== undefined) {
    return {
      kind: 'error',
      transient: false,
      quantity: quantityFromUsage(error.usage),
      tokens: tokensFromUsage(error.usage),
      cost: { state: 'absent' },
      cleanup: 'confirmed',
    };
  }
  return {
    kind: 'error',
    transient: APICallError.isInstance(error) && error.isRetryable,
    ...(APICallError.isInstance(error) &&
      error.statusCode !== undefined && { status: error.statusCode }),
    quantity: { state: 'absent' },
    cost: { state: 'absent' },
    cleanup: 'confirmed',
  };
}

async function toCompleted(
  request: StepRequest,
  step: CompletedStep,
  cleanup: ReadStep['cleanup'],
): Promise<Mapped> {
  const parsed = request.output !== undefined && step.finishReason === 'stop';
  const object: unknown = parsed
    ? await request.output.parseCompleteOutput(
        { text: step.text },
        {
          response: step.response,
          usage: step.usage,
          finishReason: step.finishReason,
        },
      )
    : undefined;
  return {
    kind: 'ok',
    finishReason: step.finishReason,
    toolCalls: laneToolCalls(step.toolCalls),
    content: laneContent(step.content),
    responseMessages: step.response.messages,
    ...(parsed ? { object } : {}),
    quantity: quantityFromUsage(step.usage),
    tokens: tokensFromUsage(step.usage),
    cost: costFromMetadata(step.providerMetadata),
    cleanup,
  };
}

export async function toNativeResult(
  request: StepRequest,
  { step, failure, cleanup }: ReadStep,
): Promise<Mapped> {
  if (failure !== undefined || step === undefined) {
    return { ...toNativeFailure(failure), cleanup };
  }
  try {
    return await toCompleted(request, step, cleanup);
  } catch (error) {
    // The reply arrived: what it stated of its cost and tokens still holds.
    return {
      ...toNativeFailure(error),
      cost: costFromMetadata(step.providerMetadata),
      tokens: tokensFromUsage(step.usage),
      cleanup,
    };
  }
}
