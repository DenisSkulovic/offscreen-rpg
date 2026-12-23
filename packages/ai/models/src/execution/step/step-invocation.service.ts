// One bounded generation step (CONTRACT, Invocation and Supplier evidence): the permit-gated send, a validated result,
// and the facts of what may have been spent. The caller runs the step's
// lifecycle (reserve, authorize, settle) around it.
import { createHash } from 'node:crypto';
import type { ModelMessage } from 'ai';
import { Exchange } from './exchange.state.js';
import type { NativeStepService } from './native-step.service.js';
import { PreviewHandoff } from './preview-handoff.state.js';
import type { ProviderModelClient } from './provider-model.client.js';
import { StepCutoff } from './step-cutoff.state.js';
import {
  describeUnsent,
  findRefusalBeforeSend,
  toSentOutcome,
  toUnsentOutcome,
} from './step-outcome.rules.js';
import type { Sent } from './step-result.types.js';
import type {
  InvokeContext,
  PreparedWire,
  StepOutcome,
  StepRequest,
} from './step.types.js';
import { StreamGuard } from './stream-guard.state.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

/** Preview queue policy: beyond these waiting for the publisher, preview turns off. */
const PREVIEW = { maxChunks: 1024, maxBytes: 256 * 1024, drainMs: 1_000 };

export class StepInvocationService {
  constructor(
    private readonly nativeStep: Pick<NativeStepService, 'invokeNative'>,
    private readonly provider: Pick<ProviderModelClient, 'captureWire'>,
    private readonly caps: StreamGuardCaps,
    /** Bounded wait for the source cancellation acknowledgement after a stop. */
    private readonly cleanupMs: number,
  ) {}

  /** Serializes the request exactly as it would be sent, without any send, permit or network call. */
  async prepareWire(request: StepRequest): Promise<PreparedWire> {
    const guard = new StreamGuard(this.caps);
    const bytes = await this.provider.captureWire(request, guard);
    return {
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.byteLength,
    };
  }

  /** One bounded, validated step with its exposure facts and the supplier's charge. */
  async invoke(request: StepRequest, ctx: InvokeContext): Promise<StepOutcome> {
    const early = findRefusalBeforeSend(
      request.abortSignal.aborted,
      ctx.deadlineAt,
      Date.now(),
    );
    if (early !== undefined) {
      return toUnsentOutcome(early);
    }
    const cutoff = new StepCutoff(request.abortSignal, ctx.deadlineAt);
    const exchange = new Exchange(ctx);
    const sent = await this.sendOnce(request, ctx, cutoff, exchange);
    const cause = cutoff.causeNow();
    if (!exchange.asked || exchange.refused) {
      return toUnsentOutcome(describeUnsent(cause, exchange.asked));
    }
    const { effectIds } = exchange;
    return toSentOutcome(request, { sent, effectIds, cause });
  }

  private async sendOnce(
    request: StepRequest,
    ctx: InvokeContext,
    cutoff: StepCutoff,
    exchange: Exchange,
  ): Promise<Sent<ModelMessage, unknown> | 'hung'> {
    const preview =
      ctx.preview &&
      new PreviewHandoff<string>({ ...PREVIEW, publish: ctx.preview });
    try {
      return await cutoff.waitFor(
        this.nativeStep.invokeNative(
          { ...request, abortSignal: cutoff.stop },
          {
            consume: exchange.consume,
            onEffectId: exchange.onEffectId,
            ...(preview && { preview }),
          },
        ),
        this.cleanupMs,
      );
    } finally {
      cutoff.clear();
      preview?.drain().catch(() => undefined);
    }
  }
}
