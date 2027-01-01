// Correcting estimated costs from the suppliers' records (MEX-55 to MEX-57). The consumer's schedule
// runs the pass; Usage keeps which attempts are due and applies what a record says.
import { SpanKind, trace } from '@opentelemetry/api';
import type { Db, Tx } from '@offscreen/db';
import type { ChargeRecord } from '@offscreen/models/execution';
import type {
  DueReconciliation,
  FinanceLock,
  NamedPayer,
  UsageServices,
} from '@offscreen/usage/composition';
import type { CallLogClient } from '../telemetry/call-log.client.js';
import { SCOPE } from '../telemetry/telemetry.types.js';
import type { CostSupplier } from './reconciliation.types.js';

/** What a claim outlasts the pass by: time to record the last answer (MEX-126). */
const CLAIM_MARGIN_MS = 30_000;

/** What became of one claimed attempt. */
type Outcome = 'corrected' | 'unchanged' | 'postponed' | 'ended' | 'failed';

/** MEX-55: one bounded pass over the attempts due at each supplier. */
export class CostReconciliationService {
  constructor(
    private readonly db: Db,
    private readonly usage: Pick<UsageServices, 'finance' | 'settlement'>,
    private readonly suppliers: readonly CostSupplier[],
    private readonly log: CallLogClient,
  ) {}

  /**
   * Until no attempt is due that it has not read, for at most `budgetMs` in all: the suppliers take
   * turns, each with up to `rows` attempts (MEX-116). A claim commits before anything is read.
   */
  async reconcileCosts(
    limits: { readonly rows: number; readonly budgetMs: number },
    signal: AbortSignal,
  ): Promise<void> {
    const { rows, budgetMs } = limits;
    const end = Date.now() + budgetMs;
    const until =
      budgetMs > 0
        ? AbortSignal.any([signal, AbortSignal.timeout(budgetMs)])
        : AbortSignal.abort();
    // A young attempt is due again within the pass; that read belongs to a later one.
    const read = new Set<string>();
    let found: boolean;
    do {
      found = false;
      for (const supplier of this.suppliers) {
        if (until.aborted) {
          return;
        }
        const claimed = await this.claim(supplier, rows, end);
        const attempts = claimed.filter((due) => !read.has(due.attemptId));
        if (attempts.length > 0) {
          found = true;
          attempts.forEach((due) => read.add(due.attemptId));
          await this.traced(supplier, attempts.length, () =>
            this.readAll(supplier, attempts, until),
          );
        }
      }
    } while (found);
  }

  /** Holds until just after the pass has to `end`. A refused or unacknowledged claim leaves its attempts to a later pass. */
  private async claim(
    supplier: CostSupplier,
    rows: number,
    end: number,
  ): Promise<readonly DueReconciliation[]> {
    const claim = await this.usage.finance.financeTransaction(
      this.db,
      // A claim moves no money, and takes estimates of many payers.
      'nobody',
      (tx, fin) =>
        this.usage.settlement.claimReconciliations(tx, fin, {
          provider: supplier.supplier,
          limit: rows,
          claimSeconds: Math.ceil((end - Date.now() + CLAIM_MARGIN_MS) / 1000),
        }),
    );
    return claim.kind === 'committed' && claim.value.kind === 'claimed'
      ? claim.value.attempts
      : [];
  }

  /** Reads each claimed attempt's record once, until the pass has to stop; how many ended each way. */
  private async readAll(
    supplier: CostSupplier,
    claimed: readonly DueReconciliation[],
    until: AbortSignal,
  ): Promise<Record<Outcome, number>> {
    const counts = {
      corrected: 0,
      unchanged: 0,
      postponed: 0,
      ended: 0,
      failed: 0,
    };
    const stopped = () => until.aborted;
    for (const due of claimed) {
      if (stopped()) {
        break;
      }
      const { effectId, item: model, host } = due;
      const record = await supplier.resolveCharge(
        { effectId, model, host },
        until,
      );
      // A read cut short says nothing of the record: the attempt is due again when its claim ends.
      if (record.kind === 'unavailable' && stopped()) {
        break;
      }
      counts[await this.apply(due, record)] += 1;
    }
    return counts;
  }

  /** MEX-55, MEX-119, MEX-120: a cost corrects, another call's record ends the reads, and anything else postpones them. */
  // Each message below is also listed in the development Collector (see `telemetry/call-log.client.ts`).
  private async apply(
    due: DueReconciliation,
    record: ChargeRecord,
  ): Promise<Outcome> {
    try {
      return await (record.kind === 'cost'
        ? this.correct(due, record.costUsd)
        : this.postpone(due, record.kind === 'other_identity'));
    } catch {
      this.log.correction(due.attemptId, 'reconciled answer not recorded');
      return 'failed';
    }
  }

  private async correct(
    due: DueReconciliation,
    costUsd: string,
  ): Promise<Outcome> {
    const { attemptId } = due;
    const answer = await this.inFinance({ attemptId }, (tx, fin) =>
      this.usage.settlement.correctAttempt(tx, fin, { attemptId, costUsd }),
    );
    switch (answer.kind) {
      case 'corrected':
        if (answer.costMicrousd > due.amountMicrousd) {
          this.log.correction(
            due.attemptId,
            'reconciled cost is above the reservation',
          );
        }
        return 'corrected';
      case 'conflict':
        this.log.correction(
          due.attemptId,
          'supplier record contradicts the reported cost',
        );
        return 'unchanged';
      case 'existing':
        return 'unchanged';
      case 'refused':
        // Such as a cost larger than Usage holds: read again later, and never after a day (USG-75).
        this.log.correction(due.attemptId, 'reconciled cost refused');
        return this.postpone(due, false);
    }
  }

  private async postpone(
    due: DueReconciliation,
    otherIdentity: boolean,
  ): Promise<Outcome> {
    const answer = await this.inFinance(
      { attemptId: due.attemptId },
      (tx, fin) =>
        this.usage.settlement.postponeReconciliation(tx, fin, {
          attemptId: due.attemptId,
          ...(otherIdentity && { otherIdentity }),
        }),
    );
    if (answer.kind === 'refused') {
      throw new Error(answer.code);
    }
    if (otherIdentity) {
      this.log.correction(
        due.attemptId,
        'supplier record is of another model or host',
      );
    }
    return answer.kind;
  }

  /** The body's value; anything but a commit is an error. */
  private async inFinance<T>(
    payer: NamedPayer,
    body: (tx: Tx, fin: FinanceLock) => Promise<T>,
  ): Promise<T> {
    const result = await this.usage.finance.financeTransaction(
      this.db,
      payer,
      body,
    );
    if (result.kind !== 'committed') {
      throw new Error(`the transaction is ${result.kind}`);
    }
    return result.value;
  }

  /** MEX-57: the span of a pass that found attempts of this supplier due. */
  private traced(
    supplier: CostSupplier,
    claimed: number,
    read: () => Promise<Record<Outcome, number>>,
  ): Promise<void> {
    return trace.getTracer(SCOPE).startActiveSpan(
      'reconcile costs',
      {
        kind: SpanKind.INTERNAL,
        attributes: {
          'gen_ai.provider.name': supplier.supplier,
          'offscreen.reconciliation.claimed': claimed,
        },
      },
      async (span) => {
        try {
          for (const [outcome, count] of Object.entries(await read())) {
            span.setAttribute(`offscreen.reconciliation.${outcome}`, count);
          }
        } finally {
          span.end();
        }
      },
    );
  }
}
