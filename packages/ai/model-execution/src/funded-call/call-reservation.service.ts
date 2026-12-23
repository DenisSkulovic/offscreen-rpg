import type { PreparedWire } from '@offscreen/models/execution';
import type { UsageServices } from '@offscreen/usage/composition';
import type { Call, ModelCallResult } from '../model-call.types.js';
import type { ModelFinanceService } from '../settling/finance.service.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import { toFinalRefusal } from './call.rules.js';
import type { ModelCallRepository } from './model-call.repository.js';

export type Reservation =
  | { readonly kind: 'reserved'; readonly usageAttemptId: string }
  | ModelCallResult;

export type Authorization =
  | { readonly kind: 'authorized' | 'revoked' | 'unknown' | 'unreleased' }
  | { readonly kind: 'refused'; readonly reason: string };

/** The money of one send in Usage: reserved, authorized once, or released unsent. */
export class CallReservationService {
  constructor(
    private readonly finance: ModelFinanceService,
    private readonly attempts: UsageServices['attempts'],
    private readonly rows: ModelCallRepository,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  /** T1: reserve at the quoted amount, or only verify the stored reservation of a replay (MEX-5). */
  async reserve(call: Call, wire: PreparedWire): Promise<Reservation> {
    const result = await this.reserveAttempt(call, wire);
    if (result.status === 'conflict') {
      return { kind: 'held' };
    }
    if (result.status !== 'denied') {
      return { kind: 'reserved', usageAttemptId: result.attemptId };
    }
    this.telemetry.noteRefusal(result.reason);
    if (result.reason === 'route_mismatch') {
      return this.failMisconfiguredRoute(call);
    }
    return result.reason === 'reservation_mismatch'
      ? { kind: 'held' }
      : toFinalRefusal(result.reason);
  }

  /**
   * Releases a call proven unsent, exactly once; counts as done only when Usage says so (MEX-8).
   * An authorized call is released on Models' proof that nothing was sent (`notSent`, USG-21).
   */
  release(
    call: Call,
    usageAttemptId: string,
    from: 'reserved' | 'authorized' = 'reserved',
  ): Promise<boolean> {
    return this.finance.commit('the release', async (tx, fin) => {
      const released = await this.attempts.releaseAttempt(tx, fin, {
        attemptId: usageAttemptId,
        execution: call.input.execution,
        ...(from === 'authorized' ? { notSent: true as const } : {}),
      });
      if (released.status !== 'released') {
        return false;
      }
      await this.rows.moveState(tx, call.row, from, { state: 'released' });
      return true;
    });
  }

  /**
   * T2: the one authorization of the one send. After the finance lock it takes the scope lock and asks
   * the consumer's `admit`; a refusal of either kind releases in the same transaction (MEX-6).
   */
  authorize(call: Call, usageAttemptId: string): Promise<Authorization> {
    const { input, row } = call;
    return this.finance.commit('the authorization', async (tx, fin) => {
      const request = {
        attemptId: usageAttemptId,
        execution: input.execution,
      };
      await input.scope.lock(tx);
      const admitted = await input.admit(tx);
      const granted = admitted
        ? await this.attempts.authorizeAttempt(tx, fin, request)
        : undefined;
      if (granted?.status === 'authorized') {
        await this.rows.moveState(tx, row, 'reserved', { state: 'authorized' });
        return { kind: 'authorized' } as const;
      }
      if (granted !== undefined && granted.status !== 'denied') {
        return { kind: 'unknown' } as const;
      }
      const released = await this.attempts.releaseAttempt(tx, fin, request);
      if (released.status !== 'released') {
        return { kind: 'unreleased' } as const;
      }
      await this.rows.moveState(tx, row, 'reserved', { state: 'released' });
      return granted === undefined
        ? ({ kind: 'revoked' } as const)
        : ({ kind: 'refused', reason: granted.reason } as const);
    });
  }

  private reserveAttempt({ input, row }: Call, wire: PreparedWire) {
    const replay = row.usageAttemptId !== null;
    return this.finance.commit('the reservation', async (tx, fin) => {
      await input.scope.lock(tx);
      const reserved = await this.attempts.reserveAttempt(tx, fin, {
        operationId: input.operationId,
        execution: input.execution,
        attemptKey: row.reservationKey,
        ...input.route,
        amountMicrousd: input.quote(wire),
        ...(replay ? { expect: 'existing' as const } : {}),
      });
      if (reserved.status === 'denied' || reserved.status === 'conflict') {
        return reserved;
      }
      await this.rows.moveState(tx, row, row.state, {
        state: 'reserved',
        usageAttemptId: reserved.attemptId,
      });
      return reserved;
    });
  }

  /** The operation's allocation does not cover this route (MEX-5): a configuration fault, nothing is sent. */
  private failMisconfiguredRoute({ input }: Call): ModelCallResult {
    console.error(
      `model call: operation ${input.operationId} call ${String(input.ordinal)} configuration fault: the route ${input.route.source}/${input.route.provider}/${input.route.item} is not an allocation of its operation`,
    );
    return { kind: 'failed', reason: 'model_failure' };
  }
}
