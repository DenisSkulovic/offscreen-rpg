import { randomUUID } from 'node:crypto';
import { setFreeze } from '../../src/account-administration.js';
import { run } from './usage.js';
import type { TestDatabase } from './database.js';

/** Freezes or unfreezes an account, or the platform (null), as an operator login does. */
export async function freeze(
  t: TestDatabase,
  accountId: string | null,
  frozen = true,
) {
  const { rows } = await t.admin.query<{ version: number | null }>(
    'select max(version) as version from usage_freeze_change where account_id is not distinct from $1',
    [accountId],
  );
  return run(t.owner, (tx, fin) =>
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
