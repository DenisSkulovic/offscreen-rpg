import type { UsageAllocationPlanEntryV1 } from '@offscreen/usage-policy/budget-policy';
import type {
  EnvelopePartition,
  OperationAccountingState,
  WindowProjectionQuantity,
} from './accounting.js';
import { inferenceOperationWindow } from '../schema/allocations.js';
import { inferenceOperation } from '../schema/operations.js';

export function partitionFromOperation(
  row: typeof inferenceOperation.$inferSelect,
): EnvelopePartition {
  return {
    envelope: {
      requests: row.envelopeRequests,
      input_tokens: row.envelopeInputTokens,
      generated_tokens: row.envelopeGeneratedTokens,
      microusd: row.envelopeMicrousd,
      background_jobs: row.envelopeBackgroundJobs,
    },
    actual: {
      requests: row.actualRequests,
      input_tokens: row.actualInputTokens,
      generated_tokens: row.actualGeneratedTokens,
      microusd: row.actualMicrousd,
      background_jobs: row.actualBackgroundJobs,
    },
    unallocated: {
      requests: row.unallocatedRequests,
      input_tokens: row.unallocatedInputTokens,
      generated_tokens: row.unallocatedGeneratedTokens,
      microusd: row.unallocatedMicrousd,
      background_jobs: row.unallocatedBackgroundJobs,
    },
    pending: {
      requests: row.pendingRequests,
      input_tokens: row.pendingInputTokens,
      generated_tokens: row.pendingGeneratedTokens,
      microusd: row.pendingMicrousd,
      background_jobs: row.pendingBackgroundJobs,
    },
  };
}

export function accountingFromOperation(
  row: typeof inferenceOperation.$inferSelect,
): OperationAccountingState {
  return {
    partition: partitionFromOperation(row),
    dispatchedRounds: row.dispatchedRounds,
  };
}

export function windowFromRow(
  row: typeof inferenceOperationWindow.$inferSelect,
): WindowProjectionQuantity {
  return {
    envelopeQuantity: row.envelopeQuantity,
    actualQuantity: row.actualQuantity,
    unallocatedQuantity: row.unallocatedQuantity,
    pendingQuantity: row.pendingQuantity,
    releasedQuantity: row.releasedQuantity,
  };
}

export function buildWindowDefinition(
  entry: UsageAllocationPlanEntryV1,
): Record<string, unknown> {
  const definition: Record<string, unknown> = {
    id: entry.budgetId,
    scope: entry.scope,
    metric: entry.metric,
    version: entry.definitionRevision,
    unit: entry.unit,
    window: entry.window,
    limit: entry.limit,
  };
  if (entry.selector !== undefined) {
    definition.selector = entry.selector;
  }
  return definition;
}