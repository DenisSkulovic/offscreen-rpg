// Restricted subpath `@offscreen/usage/composition`: transaction-scoped forms for
// the one trusted composer (@offscreen/story-play). Importers are enforced by
// dependency-cruiser (`pnpm lint:deps`) and ESLint.
export { financeTransaction } from './finance.js';
export type {
  CommitUnknown,
  Conflict,
  FinanceLock,
  FinanceResult,
  Refusal,
} from './finance.js';
export {
  authorizeDispatch,
  closeOperation,
  inspectOperation,
  observeAttempt,
  openOperation,
  releaseReserved,
  reserveAttempt,
} from './operations.js';
export {
  checkCombinedAffordability,
  checkSponsoredAllowance,
  discoverMonetaryPolicy,
  findUsageLane,
  lockActorAndPayer,
  type AffordabilityResult,
  type LaneResult,
  type MonetaryPolicyResult,
  type PayerResult,
  type SponsoredAllowanceResult,
} from './admission.js';
export type { RuleProposal, ScopeFacts } from '../operations.js';
export {
  publicationClearance,
  type ClearanceBlock,
  type ClearanceResult,
} from './clearance.js';
export {
  EXPENSE_PAGE_ROWS,
  readOperationExpense,
  type ExpenseRow,
  type ExpenseScope,
  type ExpenseSummary,
  type OperationExpense,
  type TokenCoverage,
} from './expense-read.js';
export {
  readOperationIdentity,
  type LaneTransport,
  type OperationIdentity,
} from '../db/queries.js';
export { bindRun, type BindRunResult, type RunRef } from './run.js';
export { claimPermit, consumePermit } from '../dispatch.js';
export type {
  ClaimResult,
  ComposedAuthorizeResult,
  ConsumeResult,
  DispatchPermit,
  PendingPermit,
} from '../dispatch.js';
export type {
  CloseResult,
  OpenResult,
  ReleaseReservedResult,
  ReserveResult,
  TrustedClose,
  TrustedContext,
} from '../operations.js';
export type {
  Correlation,
  EvidenceAuthentication,
  ObserveResult,
  TrustedEvidenceSource,
} from '../settlement.js';
export type {
  Admission,
  AttemptBinding,
  MoneyRule,
  Observation,
  Quote,
  ScopeRevision,
} from '../schemas.js';
