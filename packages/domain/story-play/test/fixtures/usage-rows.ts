// Usage rows and views for the fake-database unit tests: a stored `usage_operation` and
// `usage_attempt` row in the shape Drizzle returns them, and an `AttemptView` as
// `readOperation` reports it. Integration tests use the real Usage operations instead.
import { getTableName, type Table } from 'drizzle-orm';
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

/**
 * Rows for a fake `select`: Usage's sum of settled costs gets its one total row, every other
 * read gets the table's rows.
 */
export const selectedRows = (
  projection: object | undefined,
  rows: readonly unknown[],
): readonly unknown[] =>
  projection !== undefined && 'total' in projection ? [{ total: '0' }] : rows;

/** A query builder that resolves to `rows` whatever is chained onto it. */
function resolving(rows: readonly unknown[]): object {
  const builder: object = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then'
          ? (resolve: (value: readonly unknown[]) => void) => {
              resolve(rows);
            }
          : () => builder,
    },
  );
  return builder;
}

/**
 * The `select` reads of a fake executor, by table: enough for Usage's `readOperation` and
 * `lockPayer` to run for real. A table without rows reads as empty.
 */
export function usageSelects(
  tables: Readonly<Record<string, readonly unknown[]>>,
) {
  const select = (projection?: object) => ({
    from: (table: Table) =>
      resolving(selectedRows(projection, tables[getTableName(table)] ?? [])),
  });
  return {
    select,
    selectDistinctOn: (_on: unknown, projection?: object) => select(projection),
  };
}
