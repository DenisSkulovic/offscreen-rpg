// Public root: bounded data types and the one read-only inspection. Trusted
// mutation, permits and operator commands stay in package-local modules.
export { inspectOperation } from './operations.js';
export type { DenyReason } from './operations.js';
export type {
  FinancialDisposition,
  OperationInspection,
  OperationLocator,
  ReadScope,
} from './schemas.js';
