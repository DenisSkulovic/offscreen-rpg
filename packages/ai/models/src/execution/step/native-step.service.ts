// The one native call of a step: the single-consumer stream over the guarded transport, whose one reader feeds the
// preview handoff and the early effect id, mapped to a structural result.
import type { ModelMessage } from 'ai';
import { EffectIdPort } from '../transport/effect-id.state.js';
import { toNativeResult } from './native-result.mapper.js';
import type {
  CompletedStep,
  ProviderModelClient,
} from './provider-model.client.js';
import type { LaneNativeResult } from './step-result.types.js';
import { StepStream } from './step-stream.state.js';
import type { StepContext, StepRequest, StepTimeout } from './step.types.js';
import { StreamGuard } from './stream-guard.state.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

export class NativeStepService {
  constructor(
    private readonly provider: Pick<ProviderModelClient, 'openStream'>,
    private readonly caps: StreamGuardCaps,
    private readonly cleanupMs: number,
    private readonly timeout: StepTimeout | undefined,
  ) {}

  async invokeNative(
    request: StepRequest,
    ctx: StepContext,
  ): Promise<LaneNativeResult<ModelMessage, unknown>> {
    const effectIds = new EffectIdPort(ctx.onEffectId);
    const guard = new StreamGuard(this.caps, (part) => {
      effectIds.reportFromStream(part);
    });
    let step: CompletedStep | undefined;
    const errors: unknown[] = [];
    const reader = this.provider.openStream(request, ctx, guard, {
      ...(this.timeout && { timeout: this.timeout }),
      onStepEnd: (event) => {
        step = event;
      },
      onError: (error) => void errors.push(error),
    });
    const stream = new StepStream(reader, guard);
    const streamError = await stream.readAll(request.abortSignal, ctx.preview);
    const cleanup = await stream.confirmCancellation(this.cleanupMs);
    const failure = streamError ?? errors[0];
    return toNativeResult(request, { step, failure, cleanup });
  }
}
