import type { Span } from '@opentelemetry/api';
import type {
  ModelCallInput,
  ModelCallResult,
  StepInvoker,
} from '../model-call.types.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import { isSendable } from './call.rules.js';
import type { CallDispatchService } from './call-dispatch.service.js';
import type { CallRecordService } from './call-record.service.js';
import type { CallReplayService } from './call-replay.service.js';

/** One funded model call: sent once, or resolved from its record; see `db/tables.ts` for the states. */
export class ModelCallService {
  constructor(
    private readonly records: CallRecordService,
    private readonly sending: CallDispatchService,
    private readonly replay: CallReplayService,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  /** MEX-1: the operation and ordinal identify the call, and running it again is its replay. */
  runModelCall(
    invoker: StepInvoker,
    input: ModelCallInput,
  ): Promise<ModelCallResult> {
    return this.telemetry.traceCall(input, (span) =>
      this.sendOrResolve(invoker, input, span),
    );
  }

  private async sendOrResolve(
    invoker: StepInvoker,
    input: ModelCallInput,
    span: Span,
  ): Promise<ModelCallResult> {
    const row = await this.records.findOrRecord(input);
    if (row === 'erased') {
      // The input could not be stored, so the call is not sent (MEX-2).
      return { kind: 'failed', reason: 'cancelled' };
    }
    if (row === 'deadline') {
      return { kind: 'failed', reason: 'deadline' };
    }
    if (!isSendable(row)) {
      span.setAttribute('offscreen.model_call.dispatch', 'replayed');
      return this.replay.recover(input);
    }
    return this.sending.dispatch({ invoker, input, row, span });
  }
}
