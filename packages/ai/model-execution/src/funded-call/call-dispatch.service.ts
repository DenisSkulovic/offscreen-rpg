import type { PreparedWire } from '@offscreen/models/execution';
import type { Call, ModelCallResult } from '../model-call.types.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import { attemptOf, toAuthorizationRefusal } from './call.rules.js';
import type {
  Authorization,
  CallReservationService,
} from './call-reservation.service.js';
import type { AuthorizedCall, CallSendService } from './call-send.service.js';

/** Reserves, authorizes once and sends once; every stop before the send leaves the call unsent. */
export class CallDispatchService {
  constructor(
    private readonly reservations: CallReservationService,
    private readonly sender: CallSendService,
    private readonly clock: () => Date,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  async dispatch(call: Call): Promise<ModelCallResult> {
    if (call.row.state === 'recorded' && this.isPastCutoff(call)) {
      return { kind: 'failed', reason: 'deadline' };
    }
    call.span.setAttribute('offscreen.model_call.dispatch', 'not_sent');
    const wire = await this.prepareStableWire(call);
    if (wire === undefined) {
      return { kind: 'failed', reason: 'model_failure' };
    }
    const reserved = await this.reservations.reserve(call, wire);
    if (reserved.kind !== 'reserved') {
      return reserved;
    }
    const { usageAttemptId } = reserved;
    call.span.setAttribute(
      'offscreen.model_call.try',
      attemptOf(call.row.reservationKey),
    );
    const stopped = await this.stopBeforeSend(call, usageAttemptId);
    if (stopped !== undefined) {
      return stopped;
    }
    const granted = await this.reservations.authorize(call, usageAttemptId);
    return this.followAuthorization({ ...call, usageAttemptId, wire }, granted);
  }

  private isPastCutoff({ row }: Call): boolean {
    return this.clock().getTime() >= Date.parse(row.deadline);
  }

  /** A stable wire, or none: the request is serialized twice and must give identical bytes (MEX-4). */
  private async prepareStableWire({
    invoker,
    input,
  }: Call): Promise<PreparedWire | undefined> {
    const wire = await invoker.prepareWire(input.request);
    const again = await invoker.prepareWire(input.request);
    return wire.sha256 === again.sha256 ? wire : undefined;
  }

  /** A call that reached its cutoff or was cancelled before its send is released, never sent (MEX-9). */
  private async stopBeforeSend(
    call: Call,
    usageAttemptId: string,
  ): Promise<ModelCallResult | undefined> {
    const cancelled = call.input.request.abortSignal.aborted;
    if (!cancelled && !this.isPastCutoff(call)) {
      return undefined;
    }
    return (await this.reservations.release(call, usageAttemptId))
      ? { kind: 'failed', reason: cancelled ? 'cancelled' : 'deadline' }
      : { kind: 'held' };
  }

  /** What the authorization allows: the one send, or the stop it says (MEX-6, MEX-8). */
  private async followAuthorization(
    call: AuthorizedCall,
    granted: Authorization,
  ): Promise<ModelCallResult> {
    switch (granted.kind) {
      case 'revoked':
        return { kind: 'failed', reason: 'cancelled' };
      case 'refused':
        this.telemetry.noteRefusal(granted.reason);
        return toAuthorizationRefusal(granted.reason);
      case 'unknown':
      case 'unreleased':
        return { kind: 'held' };
      case 'authorized':
        return this.sendOnce(call);
    }
  }

  /** Models proved nothing was sent, so Usage releases the authorized reservation (USG-21). */
  private async sendOnce(call: AuthorizedCall): Promise<ModelCallResult> {
    const sent = await this.sender.send(call);
    if (sent !== 'unsent') {
      return sent;
    }
    return (await this.reservations.release(
      call,
      call.usageAttemptId,
      'authorized',
    ))
      ? { kind: 'released' }
      : { kind: 'held' };
  }
}
