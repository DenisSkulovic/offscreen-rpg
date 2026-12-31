// Rows no service can make for a case: a deadline that has passed, many limits at once, a meter alone.
import type { Client } from 'pg';

import type { Route } from './provisional.js';
import { scopeParts } from './provisional.js';

/** Moves an operation's deadline `ago` into the past, as only time can. */
export async function expire(
  admin: Client,
  operationId: string,
  ago = '1 second',
): Promise<void> {
  await admin.query(
    `
      UPDATE usage_operation
      SET
        deadline = now() - $2::interval
      WHERE
        id = $1
    `,
    [operationId, ago],
  );
}

/** Gives an account `active` elapsed limits at once, of 100 minutes and up, and one retired. */
export async function fillLimits(
  admin: Client,
  accountId: string,
  active: number,
): Promise<void> {
  await admin.query(
    `
      INSERT INTO
        usage_limit (
          id,
          mode,
          account_id,
          "window",
          duration_minutes,
          amount_microusd,
          version,
          retired_at
        )
      SELECT
        gen_random_uuid(),
        'scripted',
        $1,
        'elapsed',
        100 + n,
        1000,
        1,
        CASE
          WHEN n = 0 THEN now()
        END
      FROM
        generate_series(0, $2::int) n
    `,
    [accountId, active],
  );
}

/** A meter of one scope with 7 settled and 3 held. */
export async function insertMeter(
  admin: Client,
  accountId: string,
  mode: 'scripted' | 'live',
  scope: Partial<Route>,
): Promise<void> {
  const { source, provider, item } = scopeParts(scope);
  await admin.query(
    `
      INSERT INTO
        usage_meter (
          id,
          mode,
          account_id,
          source,
          provider,
          item,
          settled_microusd,
          held_microusd
        )
      VALUES
        (gen_random_uuid(), $1, $2, $3, $4, $5, 7, 3)
    `,
    [mode, accountId, source, provider, item],
  );
}
