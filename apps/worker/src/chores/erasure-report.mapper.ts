// What one run of the erasure of accounts says of itself as a command's report (WRK-113).
import type { ErasureRunReport } from '@offscreen/account-erasure';
import type { ChoreReport } from './chore.types.js';

export function toErasureChoreReport({
  erased,
  unfinished,
  overdue,
}: ErasureRunReport): ChoreReport {
  return {
    counts: { erased, unfinished, overdue: overdue.count },
    late: overdue.count > 0,
  };
}
