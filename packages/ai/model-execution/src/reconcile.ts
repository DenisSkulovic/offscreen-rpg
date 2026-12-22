// Correcting estimated costs from the suppliers' records (MEX-55 to MEX-57). The consumer's recovery
// runs the pass; Usage keeps which attempts are due and applies what a record says.
import { SpanKind, trace } from '@opentelemetry/api';
import type { Db, Tx } from '@offscreen/db';
import {
  readCharge,
  type ChargeRecord,
  type Transport,
} from '@offscreen/models/execution';
import {
  usageOf,
  type DueReconciliation,
  type FinanceLock,
  type UsageOperations,
} from '@offscreen/usage/composition';
import { SCOPE } from './telemetry.js';
import type { UsageSource } from './types.js';

/** How long one pass may take (MEX-56). */
export const RECONCILIATION_BUDGET_MS = 30_000;
/** What a claim outlasts the pass by: time to record the last answer (MEX-56). */
const CLAIM_MARGIN_MS = 30_000;

/** A supplier whose records can be read: the transport its calls were sent through. */
export type CostSupplier = Pick<Transport, 'supplier' | 'readGeneration'>;

export type Reconciliation =
  | { readonly kind: 'correct'; readonly costUsd: string }
  /** Read again later. */
  | { readonly kind: 'postpone' }
  /** Never read again: the record is another call's. */
  | { readonly kind: 'end' };

/** MEX-55: what the supplier's record does to the estimate it was read for. */
export function decideReconciliation(record: ChargeRecord): Reconciliation {
  switch (record.kind) {
    case 'cost':
      return { kind: 'correct', costUsd: record.costUsd };
    case 'other_identity':
      return { kind: 'end' };
    case 'unavailable':
      return { kind: 'postpone' };
  }
}

/** What became of one claimed attempt. */
type Outcome = 'corrected' | 'unchanged' | 'postponed' | 'ended' | 'failed';

interface Pass {
  readonly db: Db;
  readonly usage: UsageOperations;
}

/** The body's value; anything but a commit is an error. */
async function inFinance<T>(
  { db, usage }: Pass,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<T> {
  const result = await usage.financeTransaction(db, body);
  if (result.status !== 'committed') {
    throw new Error(`the transaction is ${result.status}`);
  }
  return result.value;
}

/** A fixed text and the attempt's id, never a record or an error's text. */
const warn = ({ attemptId }: DueReconciliation, text: string) => {
  console.warn(`reconciliation: attempt ${attemptId}: ${text}`);
};

async function correct(
  pass: Pass,
  due: DueReconciliation,
  costUsd: string,
): Promise<Outcome> {
  const { attemptId } = due;
  const answer = await inFinance(pass, (tx, fin) =>
    pass.usage.correctAttempt(tx, fin, { attemptId, costUsd }),
  );
  switch (answer.status) {
    case 'corrected':
      if (answer.costMicrousd > due.amountMicrousd) {
        warn(due, 'the cost is above the reservation');
      }
      return 'corrected';
    case 'conflict':
      warn(due, 'the record contradicts the cost already reported');
      return 'unchanged';
    case 'existing':
      return 'unchanged';
    case 'denied':
      // Such as a cost larger than Usage holds: read again later, and never after a day (USG-75).
      warn(due, 'the cost was refused');
      return postpone(pass, due, false);
  }
}

async function postpone(
  pass: Pass,
  due: DueReconciliation,
  otherIdentity: boolean,
): Promise<Outcome> {
  const answer = await inFinance(pass, (tx, fin) =>
    pass.usage.postponeReconciliation(tx, fin, {
      attemptId: due.attemptId,
      ...(otherIdentity && { otherIdentity }),
    }),
  );
  if (answer.status === 'denied') {
    throw new Error(answer.reason);
  }
  if (otherIdentity) {
    warn(due, 'the record is of another model or host');
  }
  return answer.status;
}

/** Records what the supplier's record says, in a transaction of its own. */
async function apply(
  pass: Pass,
  due: DueReconciliation,
  record: ChargeRecord,
): Promise<Outcome> {
  const decided = decideReconciliation(record);
  try {
    return await (decided.kind === 'correct'
      ? correct(pass, due, decided.costUsd)
      : postpone(pass, due, decided.kind === 'end'));
  } catch {
    warn(due, 'the answer was not recorded');
    return 'failed';
  }
}

/** Reads each claimed attempt's record once, until the pass has to stop; how many ended each way. */
async function readAll(
  pass: Pass,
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
    const record = await readCharge(supplier, { effectId, model, host }, until);
    // A read cut short says nothing of the record: the attempt is due again when its claim ends.
    if (record.kind === 'unavailable' && stopped()) {
      break;
    }
    counts[await apply(pass, due, record)] += 1;
  }
  return counts;
}

/** MEX-57: the span of a pass that found attempts of this supplier due. */
function traced(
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

/**
 * MEX-55: one bounded pass over the attempts due at each supplier, up to `rows` of each, for at most
 * `budgetMs` in all. A claim commits before anything is read.
 */
export async function reconcileCosts(
  deps: UsageSource & {
    readonly db: Db;
    readonly suppliers: readonly CostSupplier[];
  },
  limits: { readonly rows: number; readonly budgetMs: number },
  signal: AbortSignal,
): Promise<void> {
  const pass: Pass = { db: deps.db, usage: usageOf(deps) };
  const { rows, budgetMs } = limits;
  const until =
    budgetMs > 0
      ? AbortSignal.any([signal, AbortSignal.timeout(budgetMs)])
      : AbortSignal.abort();
  for (const supplier of deps.suppliers) {
    if (until.aborted) {
      return;
    }
    const claim = await pass.usage.financeTransaction(pass.db, (tx, fin) =>
      pass.usage.claimReconciliations(tx, fin, {
        provider: supplier.supplier,
        limit: rows,
        claimSeconds: Math.ceil((budgetMs + CLAIM_MARGIN_MS) / 1000),
      }),
    );
    // A refused or unacknowledged claim leaves its attempts to a later pass.
    if (claim.status === 'committed' && claim.value.status === 'claimed') {
      const { attempts } = claim.value;
      if (attempts.length > 0) {
        await traced(supplier, attempts.length, () =>
          readAll(pass, supplier, attempts, until),
        );
      }
    }
  }
}
