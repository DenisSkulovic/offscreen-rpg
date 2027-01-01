// What the release before does to the held money of the meters, which this release names nowhere
// (USG-300): its own two statements, for one route of a scripted operation. It goes with the column.
import type { Client } from 'pg';

import type { Route } from './provisional.js';

const PAYERS_AND_SCOPES = `
  (
    VALUES
      (NULL::uuid),
      ($1::uuid)
  ) AS payer (account_id)
  CROSS JOIN (
    VALUES
      (NULL::text, NULL::text, NULL::text),
      ($2, NULL, NULL),
      (NULL, $3, NULL),
      ($2, $3, NULL),
      ($2, $3, $4)
  ) AS scope (source, provider, item)
`;

/** Adds `held` to the ten meters of a route, as an opening (positive) or a closing (negative) did. */
export async function moveHeldAsBefore(
  admin: Client,
  accountId: string,
  { source, provider, item }: Route,
  held: bigint,
): Promise<void> {
  const route = [accountId, source, provider, item];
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
      SELECT
        gen_random_uuid(),
        'scripted',
        payer.account_id,
        scope.source,
        scope.provider,
        scope.item,
        0,
        0
      FROM
        ${PAYERS_AND_SCOPES}
      ON CONFLICT DO NOTHING
    `,
    route,
  );
  await admin.query(
    `
      UPDATE usage_meter AS meter
      SET
        held_microusd = meter.held_microusd + $5::bigint
      FROM
        ${PAYERS_AND_SCOPES}
      WHERE
        meter.mode = 'scripted'
        AND meter.account_id IS NOT DISTINCT FROM payer.account_id
        AND meter.source IS NOT DISTINCT FROM scope.source
        AND meter.provider IS NOT DISTINCT FROM scope.provider
        AND meter.item IS NOT DISTINCT FROM scope.item
    `,
    [...route, held],
  );
}

/** The held and settled money of the account's scripted meter over everything. */
export async function readMeterAsBefore(
  admin: Client,
  accountId: string,
): Promise<{ readonly settled: string; readonly held: string } | undefined> {
  const { rows } = await admin.query<{ settled: string; held: string }>(
    `
      SELECT
        settled_microusd::text AS settled,
        held_microusd::text AS held
      FROM
        usage_meter
      WHERE
        mode = 'scripted'
        AND account_id = $1
        AND source IS NULL
        AND provider IS NULL
        AND item IS NULL
    `,
    [accountId],
  );
  return rows[0];
}
