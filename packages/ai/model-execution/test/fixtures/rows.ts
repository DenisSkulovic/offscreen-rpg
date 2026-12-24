import type { TestDatabase } from '@offscreen/db/test-database';

/** What one statement returns, run outside the package's own logins and transactions. */
export async function rowsOf(
  fx: TestDatabase,
  text: string,
  params: readonly unknown[] = [],
): Promise<readonly Record<string, unknown>[]> {
  const { rows } = await fx.admin.query<Record<string, unknown>>(text, [
    ...params,
  ]);
  return rows;
}
