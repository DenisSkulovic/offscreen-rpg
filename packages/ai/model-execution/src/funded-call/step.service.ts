import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import type { StepInvoker } from '../model-call.types.js';
import type { ModelCallService } from './model-call.service.js';
import { toCallInput, toObservation } from './step.mapper.js';
import type { StepSource } from './step.types.js';

/** A call proven unsent is sent again at most this often within one step (MEX-21). */
const MAX_UNSENT_RETRIES = 3;

/**
 * MEX-21: the turn's step port. Each step is a funded call whose outcome is read back from the
 * database. A failed call becomes a failed observation, a held one an unknown observation, and
 * a call proven unsent is retried a bounded number of times. A throw is the consumer's to handle.
 */
export class StepService {
  constructor(private readonly calls: Pick<ModelCallService, 'runModelCall'>) {}

  generateStep(invoker: StepInvoker, source: StepSource) {
    return (request: TurnStepRequest): Promise<StepObservation> =>
      this.observe(invoker, source, request);
  }

  private async observe(
    invoker: StepInvoker,
    source: StepSource,
    request: TurnStepRequest,
  ): Promise<StepObservation> {
    const input = toCallInput(source, request);
    for (let sends = 0; sends <= MAX_UNSENT_RETRIES; sends += 1) {
      const result = await this.calls.runModelCall(invoker, input);
      await source.onResult?.(result);
      switch (result.kind) {
        case 'accepted':
          return toObservation(result.resultText);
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
  }
}
