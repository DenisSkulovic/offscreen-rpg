// One bounded generation step (CONTRACT, Invocation and Supplier evidence): the permit-gated send, a validated result,
// and the facts of what may have been spent. The caller runs the step's
// lifecycle (reserve, authorize, settle) around it.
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
    const guard = new StreamGuardState(this.caps);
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
    const cutoff = new StepCutoffState(request.abortSignal, ctx.deadlineAt);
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
      preview?.drain().catch(() => undefined);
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
    const errors: unknown[] = [];
    const reader = this.provider.openStream(request, record, guard, {
      ...(this.timeout && { timeout: this.timeout }),
      onStepEnd: (event) => {
        step = event;
      },
      onError: (error) => void errors.push(error),
    });
    const stream = new StepStreamState(reader, guard);
    const streamError = await stream.readAll(request.abortSignal, preview);
    const cleanup = await stream.confirmCancellation(this.cleanupMs);
    const failure = streamError ?? errors[0];
    return toNativeResult(request, { step, failure, cleanup });
  }
}
