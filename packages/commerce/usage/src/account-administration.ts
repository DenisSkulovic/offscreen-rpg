// `@offscreen/usage/administration`: accounts, limits and freezes for operators.
// Importers are limited to Admin by dependency-cruiser (`pnpm lint:deps`);
// the local provisioning scripts load the built module directly.
import type { Db, Tx } from '@offscreen/db';
import { FinanceLockRepository } from './finance/finance-lock.repository.js';
import type { FinanceLock } from './finance/finance-lock.state.js';
import { FinanceTransactionService } from './finance/finance-transaction.service.js';
import type { FinanceResult } from './finance/refusal.rules.js';

const finance = new FinanceTransactionService(new FinanceLockRepository());

export const financeTransaction = <T>(
  db: Db,
  body: (tx: Tx, fin: FinanceLock) => Promise<T>,
): Promise<FinanceResult<T>> => finance.financeTransaction(db, body);
export type { FinanceLock };
export type { FinanceResult };
export type {
  CommitUnknown,
  Conflict,
  Refusal,
} from './finance/refusal.rules.js';
export { createAccount } from './accounts.js';
export { listUsageAccounts, type ListedAccount } from './account-list.js';
export {
  readPlatformFreeze,
  setFreeze,
  type FreezeState,
  type SetFreezeInput,
} from './freeze.js';
export { retireLimit, setLimit } from './limits.js';
export {
  readAccountSpending,
  readAccountUsage,
  readPlatformLimits,
  type AccountSpending,
  type AccountUsage,
  type LimitUsage,
  type ScopeSpending,
} from './account-usage.js';
export { readOperation } from './reads.js';
export type {
  Mode,
  RetireLimitInput,
  SetLimitInput,
  SpendingInput,
} from './inputs.js';
