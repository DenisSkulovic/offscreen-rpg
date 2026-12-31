import type { ChargeRecordService } from '@offscreen/models/execution';

/** How long one pass may take (MEX-56). */
export const RECONCILIATION_BUDGET_MS = 3 * 60_000;

/** A supplier whose records can be read: those of the transport its calls were sent through. */
export type CostSupplier = Pick<
  ChargeRecordService,
  'supplier' | 'resolveCharge'
>;
