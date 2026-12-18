// Usage rows and views for the fake-database unit tests: a stored `usage_operation` and
// `usage_attempt` row in the shape Drizzle returns them, and an `AttemptView` as
// `readOperation` reports it. Integration tests use the real Usage operations instead.
import type { AttemptView } from '@offscreen/usage/composition';

export const USAGE_OPERATION = '00000000-0000-4000-8000-000000000001';
export const USAGE_ACCOUNT = '00000000-0000-4000-8000-0000000000ac';

export const operationRow = (overrides: Record<string, unknown> = {}) => ({
  id: USAGE_OPERATION,
  taskKey: 'story-play/a',
  mode: 'scripted',
  accountId: USAGE_ACCOUNT,
  capMicrousd: 100n,
  maxAttempts: 4,
  deadline: '2027-01-01T00:00:00.000Z',
  actorId: 'u',
  purpose: 'opening',
  storyId: 's',
  execution: null,
  openedAt: '2026-01-01T00:00:00.000Z',
  openedDay: '2026-01-01',
  closedAt: null,
  outcome: null,
  settledMicrousd: 0n,
  reservedMicrousd: 0n,
  attemptCount: 0,
  ...overrides,
});

export const attemptRow = (
  id: string,
  state: AttemptView['state'],
  overrides: Record<string, unknown> = {},
) => ({
  id,
  operationId: USAGE_OPERATION,
  attemptKey: id,
  source: 'llm',
  provider: 'provider',
  item: 'model',
  amountMicrousd: 1n,
  state,
  effectId: null,
  costUsd: state === 'settled' ? '0' : null,
  costMicrousd: state === 'settled' ? 0n : null,
  measurements: null,
  ...overrides,
});

export const attemptView = (
  state: AttemptView['state'],
  flags: readonly string[] = [],
): AttemptView => ({
  attemptId: `attempt-${state}`,
  attemptKey: state,
  source: 'llm',
  provider: 'provider',
  item: 'model',
  state,
  amountMicrousd: 1n,
  effectId: null,
  costUsd: null,
  costMicrousd: null,
  measurements: null,
  settledBy: null,
  flags,
});
