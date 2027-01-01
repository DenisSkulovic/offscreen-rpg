import type { DueOrder } from '../ending/ending.repository.js';
import type { MembershipCancellationService } from '../ending/membership-cancellation.service.js';
import { errorCode } from '../stripe/stripe-error.rules.js';
import type { StripeEventService } from '../events/stripe-event.service.js';
import {
  countFailure,
  countLeft,
  countTaken,
  failureCode,
  hasTime,
  LISTING_TIME_MS,
  MAX_EVENTS,
  MAX_ORDERS,
  ORDER_TIME_MS,
  startReport,
  WORK_TIME_MS,
} from './sweep.rules.js';
import type { SweepReport } from './sweep.rules.js';

/** One bounded run that does what is due for every account. */
export class SweepService {
  constructor(
    private readonly stripeEvents: StripeEventService,
    private readonly cancellation: MembershipCancellationService,
    private readonly clock: () => Date,
  ) {}

  /**
   * The orders to end a membership are carried out, then what Stripe could not deliver is stored,
   * then what is stored is worked off (BIL-24, BIL-224).
   */
  async reconcileBilling(
    report: (soFar: SweepReport) => void,
  ): Promise<SweepReport> {
    const startedAt = this.clock();
    const carried = await this.carryOutOrders(startedAt, report);
    const listed = await this.storeUndelivered(startedAt, carried, report);
    report(listed);
    return await this.processStored(startedAt, listed, report);
  }

  /** One at a time; one that fails is counted and left for a later sweep (BIL-224, BIL-227). */
  private async carryOutOrders(
    startedAt: Date,
    report: (soFar: SweepReport) => void,
  ): Promise<SweepReport> {
    const due = await this.cancellation.listDue(MAX_ORDERS);
    let soFar = await this.countOrders(startReport());
    for (const order of due) {
      if (!hasTime(startedAt, this.clock(), ORDER_TIME_MS)) {
        break;
      }
      soFar = await this.countOrders(await this.carryOutCounted(order, soFar));
      report(soFar);
    }
    return soFar;
  }

  private async carryOutCounted(
    order: DueOrder,
    soFar: SweepReport,
  ): Promise<SweepReport> {
    const code = await this.cancellation
      .carryOut(order)
      .then((failed) => failed, errorCode);
    return countTaken(soFar, code);
  }

  private async countOrders(soFar: SweepReport): Promise<SweepReport> {
    return countLeft(soFar, await this.cancellation.countUnfinished());
  }

  /** Page by page until the list ends or its time is up (BIL-160, BIL-162, BIL-164). */
  private async storeUndelivered(
    startedAt: Date,
    carried: SweepReport,
    report: (soFar: SweepReport) => void,
  ): Promise<SweepReport> {
    let soFar = carried;
    let after: string | undefined;
    do {
      if (!hasTime(startedAt, this.clock(), LISTING_TIME_MS)) {
        return { ...soFar, listing: 'cut_off' };
      }
      try {
        const page = await this.stripeEvents.storeUndelivered(after);
        after = page.next;
        soFar = {
          ...soFar,
          listed: soFar.listed + page.listed,
          stored: soFar.stored + page.stored,
          listing: after === undefined ? 'complete' : 'running',
        };
      } catch (error) {
        const failures = countFailure(soFar.failures, errorCode(error));
        return { ...soFar, listing: 'failed', failures };
      }
      if (after !== undefined) {
        report(soFar);
      }
    } while (after !== undefined);
    return soFar;
  }

  /** One at a time; one that fails is counted and left for a later sweep (BIL-114, BIL-121, BIL-122). */
  private async processStored(
    startedAt: Date,
    listed: SweepReport,
    report: (soFar: SweepReport) => void,
  ): Promise<SweepReport> {
    const due = await this.stripeEvents.listUnprocessed(MAX_EVENTS);
    let soFar: SweepReport = { ...listed, due: due.length };
    for (const { id } of due) {
      if (!hasTime(startedAt, this.clock(), WORK_TIME_MS)) {
        break;
      }
      soFar = await this.processCounted(id, soFar);
      report(soFar);
    }
    const sweep = soFar.taken < due.length ? 'cut_off' : 'complete';
    const last: SweepReport = { ...soFar, sweep };
    report(last);
    return last;
  }

  private async processCounted(
    eventId: string,
    soFar: SweepReport,
  ): Promise<SweepReport> {
    const code = await this.stripeEvents
      .processEvent(eventId)
      .then(failureCode, errorCode);
    return {
      ...soFar,
      taken: soFar.taken + 1,
      failures:
        code === undefined
          ? soFar.failures
          : countFailure(soFar.failures, code),
    };
  }
}
