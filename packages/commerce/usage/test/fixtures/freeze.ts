import { randomUUID } from 'node:crypto';
import { setFreeze } from './administration.js';
import { run } from './usage.js';
import type { TestDatabase } from '@offscreen/db/test-database';

/** Freezes or unfreezes an account, or the platform (null), as an operator login does. */
export async function freeze(
  t: TestDatabase,
  accountId: string | null,
  frozen = true,
) {
  const { rows } = await t.admin.query<{ version: number | null }>(
    `
      SELECT
        max(version) AS version
      FROM
        usage_freeze_change
      WHERE
        account_id IS NOT DISTINCT FROM $1
    `,
    [accountId],
  );
  return await run(t.owner, (tx, fin) =>
    setFreeze(tx, fin, {
      changeId: randomUUID(),
      accountId,
      frozen,
      expectedVersion: rows[0]?.version ?? null,
      operatorId: 'operator',
      reason: 'test',
    }),
  );
}
