// One bounded generation step (CONTRACT, Invocation and Supplier evidence): the permit-gated send, a validated result,
// and the facts of what may have been spent. The caller runs the step's
// lifecycle (reserve, authorize, settle) around it.
import { createHash } from 'node:crypto';
import type { ModelMessage } from 'ai';
import { EffectIdPort } from '../transport/effect-id.state.js';
import { Exchange } from './exchange.state.js';
import { toNativeResult } from './native-result.mapper.js';
import { PreviewHandoff } from './preview-handoff.state.js';
import type { ProviderModelClient } from './provider-model.client.js';
import { StepCutoff } from './step-cutoff.state.js';
import {
  describeUnsent,
  findRefusalBeforeSend,
  toSentOutcome,
  toUnsentOutcome,
} from './step-outcome.rules.js';
import type {
  CompletedStep,
  LaneNativeResult,
  Sent,
} from './step-result.types.js';
import { StepStream } from './step-stream.state.js';
import type {
  InvokeContext,
  PreparedWire,
  StepContext,
  StepOutcome,
  StepRequest,
  StepTimeout,
} from './step.types.js';
import { StreamGuard } from './stream-guard.state.js';
import type { StreamGuardCaps } from './stream-guard.types.js';

/** Preview queue policy: beyond these waiting for the publisher, preview turns off. */
const PREVIEW = { maxChunks: 1024, maxBytes: 256 * 1024, drainMs: 1_000 };

export class StepInvocationService {
  constructor(
    private readonly provider: Pick<
      ProviderModelClient,
      'openStream' | 'captureWire'
    >,
    private readonly caps: StreamGuardCaps,
    /** Bounded wait for the source cancellation acknowledgement after a stop. */
    private readonly cleanupMs: number,
    private readonly timeout: StepTimeout | undefined,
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
        this.invokeNative(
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

  /**
   * The one native call of a step: the single-consumer stream over the guarded transport, whose one reader feeds the
   * preview handoff and the early effect id, mapped to a structural result.
   */
  private async invokeNative(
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
