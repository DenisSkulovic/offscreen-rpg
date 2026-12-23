import type {
  usageAllocation,
  usageAttempt,
  usageOperation,
} from '../db/tables/index.js';

export type OperationRow = typeof usageOperation.$inferSelect & {
  readonly expired: boolean;
};
export type AllocationRow = typeof usageAllocation.$inferSelect;
export type AttemptRow = typeof usageAttempt.$inferSelect;
