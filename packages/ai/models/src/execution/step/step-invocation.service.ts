import { createHash } from 'node:crypto';
import { toNativeResult } from './native-result.mapper.js';
import { PreviewHandoffState } from './preview-handoff.state.js';
import type { ProviderModelClient } from './provider-model.client.js';
import { SendRecordState } from './send-record.state.js';
import { StepCutoffState } from './step-cutoff.state.js';
import {
  describeUnsent,
  findRefusalBeforeSend,
  toSentOutcome,
  toUnsentOutcome,
} from './step-outcome.rules.js';
import type { CompletedStep, NativeResult, Sent } from './step-result.types.js';
import { StepStreamState } from './step-stream.state.js';
import type {
  InvokeContext,
  PreparedWire,
  StepOutcome,
  StepRequest,
  StepTimeout,
} from './step.types.js';
import { StreamGuardState } from './stream-guard.state.js';
import type { StreamGuardCaps } from './stream-guard.types.js';
import { ToolInputState } from './tool-input.state.js';
import { toWireInputs } from './wire-inputs.mapper.js';

/** Preview queue policy: beyond these waiting for the publisher, preview turns off (MOD-84, MOD-87). */
const PREVIEW = { maxChunks: 1024, maxBytes: 256 * 1024, drainMs: 1000 };

/** One bounded generation step: the permit-gated send, a validated result and the facts of what may have been spent. */
export class StepInvocationService {
  constructor(
    private readonly provider: Pick<
      ProviderModelClient,
      'openStream' | 'captureWire'
    >,
    private readonly caps: StreamGuardCaps,
    /** Bounded wait for the source cancellation acknowledgement after a stop. */
    private readonly cleanupMs: number,
    private readonly clock: () => Date,
    private readonly timeout: StepTimeout | undefined,
  ) {}

  /** Serializes the request exactly as it would be sent, without any send, permit or network call (MOD-7, MOD-47). */
  async prepareWire(request: StepRequest): Promise<PreparedWire> {
    const guard = new StreamGuardState(this.caps);
    const bytes = await this.provider.captureWire(request, guard);
    return {
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      size: bytes.byteLength,
      inputs: toWireInputs(bytes),
    };
  }

  /** One bounded, validated step with its exposure facts and what the supplier stated (MOD-11). */
  async invoke(request: StepRequest, ctx: InvokeContext): Promise<StepOutcome> {
    const early = findRefusalBeforeSend(
      request.abortSignal.aborted,
      ctx.deadlineAt,
      this.clock().getTime(),
    );
    if (early !== undefined) {
      return toUnsentOutcome(early);
    }
    const cutoff = new StepCutoffState(
      request.abortSignal,
      ctx.deadlineAt,
      this.clock,
    );
    const record = new SendRecordState(ctx);
    const sent = await this.sendOnce(request, ctx, cutoff, record);
    const cause = cutoff.causeNow();
    if (!record.asked || record.refused) {
      return toUnsentOutcome(describeUnsent(cause, record.asked));
    }
    const { effectIds } = record;
    return toSentOutcome(request, { sent, effectIds, cause });
  }

  private async sendOnce(
    request: StepRequest,
    ctx: InvokeContext,
    cutoff: StepCutoffState,
    record: SendRecordState,
  ): Promise<Sent | 'hung'> {
    const preview =
      ctx.preview &&
      new PreviewHandoffState<string>({ ...PREVIEW, publish: ctx.preview });
    try {
      return await cutoff.waitFor(
        this.invokeNative(
          { ...request, abortSignal: cutoff.stop },
          record,
          preview,
        ),
        this.cleanupMs,
      );
    } finally {
      cutoff.clear();
      // Not awaited: the drain is no part of the step's cleanup, and it never rejects (MOD-85).
      preview?.drain().catch(() => {
        void 0;
      });
    }
  }

  /**
   * The one native call of a step: the single-consumer stream over the guarded transport, whose one reader feeds the
   * preview handoff and the early effect id, mapped to a structural result.
   */
  private async invokeNative(
    request: StepRequest,
    record: SendRecordState,
    preview: PreviewHandoffState<string> | undefined,
  ): Promise<NativeResult> {
    const guard = new StreamGuardState(this.caps, record.readStreamPart);
    let step: CompletedStep | undefined;
    const inputs = new ToolInputState();
    const reader = this.provider.openStream(request, record, guard, {
      ...(this.timeout && { timeout: this.timeout }),
      inputs,
      onStepEnd: (event) => {
        step = event;
      },
      // The stream carries the same error as a part; without this port the SDK would log it.
      onError: () => undefined,
    });
    const stream = new StepStreamState(reader, guard);
    const failure = await stream.readAll(request.abortSignal, preview);
    const cleanup = await stream.confirmCancellation(this.cleanupMs);
    const hasOtherCalls = inputs.hasOtherCalls();
    return await toNativeResult(request, {
      step,
      failure,
      cleanup,
      hasOtherCalls,
    });
  }
}
