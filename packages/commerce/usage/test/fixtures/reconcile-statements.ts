// The statements the reconciliation helper shares: the money each scope should hold, recomputed.

/** One row per allocation and payer-scope the allocation puts money into. */
const POSITIONS = `
  SELECT
    operation.mode,
    operation.id AS operation_id,
    operation.account_id,
    operation.opened_day,
    operation.outcome,
    allocation.source,
    allocation.provider,
    allocation.item,
    allocation.settled_microusd AS settled,
    CASE
      WHEN operation.closed_at IS NOT NULL THEN allocation.reserved_microusd
      ELSE greatest(
        allocation.cap_microusd - allocation.settled_microusd - allocation.reserved_microusd,
        0
      ) + allocation.reserved_microusd
    END AS held
  FROM
    usage_allocation AS allocation
    INNER JOIN usage_operation AS operation ON operation.id = allocation.operation_id
`;

/** History closed before failed work counted: a failed operation's cost is on no account meter. */
export function scoped(accountSettled: string): string {
  return `
    SELECT
      spent.mode,
      payer.account_id,
      spent.opened_day,
      touched.source,
      touched.provider,
      touched.item,
      payer.settled,
      spent.held
    FROM
      (${POSITIONS}) AS spent
      CROSS JOIN lateral (
        VALUES
          (NULL::uuid, spent.settled),
          (spent.account_id, ${accountSettled})
      ) AS payer (account_id, settled)
      CROSS JOIN lateral (
        VALUES
          (NULL::text, NULL::text, NULL::text),
          (spent.source, NULL, NULL),
          (NULL, spent.provider, NULL),
          (spent.source, spent.provider, NULL),
          (spent.source, spent.provider, spent.item)
      ) AS touched (source, provider, item)
  `;
}

export function sameKey(a: string, b: string): string {
  return `${a}.mode = ${b}.mode AND ${a}.account_id IS NOT DISTINCT FROM ${b}.account_id
   AND ${a}.source IS NOT DISTINCT FROM ${b}.source AND ${a}.provider IS NOT DISTINCT FROM ${b}.provider
   AND ${a}.item IS NOT DISTINCT FROM ${b}.item`;
}
