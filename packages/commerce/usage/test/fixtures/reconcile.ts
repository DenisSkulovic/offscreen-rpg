// The reconciliation helper (USG-38): recomputes every meter, meter day, elapsed window and
// operation window attribution from the operations, allocations, attempts and recorded
// attributions, and fails on any difference. Every Usage integration file that moves money
// calls it after each scenario. It reads with a superuser session and writes nothing.
import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { show } from './usage.js';

/** One row per allocation and payer-scope the allocation puts money into. */
const POSITIONS = `
  select o.mode, o.id as operation_id, o.account_id, o.opened_day, o.outcome,
         a.source, a.provider, a.item, a.settled_microusd as settled,
         case when o.closed_at is not null then a.reserved_microusd
              else greatest(a.cap_microusd - a.settled_microusd - a.reserved_microusd, 0) + a.reserved_microusd end as held
  from usage_allocation a join usage_operation o on o.id = a.operation_id`;

/** History closed before failed work counted: a failed operation's cost is on no account meter. */
const scoped = (accountSettled: string) => `
  select p.mode, payer.account_id, p.opened_day, k.source, k.provider, k.item, payer.settled, p.held
  from (${POSITIONS}) p
  cross join lateral (values
    (null::uuid, p.settled),
    (p.account_id, ${accountSettled})
  ) as payer(account_id, settled)
  cross join lateral (values
    (null::text, null::text, null::text), (p.source, null, null), (null, p.provider, null),
    (p.source, p.provider, null), (p.source, p.provider, p.item)
  ) as k(source, provider, item)`;

const sameKey = (a: string, b: string) =>
  `${a}.mode = ${b}.mode and ${a}.account_id is not distinct from ${b}.account_id
   and ${a}.source is not distinct from ${b}.source and ${a}.provider is not distinct from ${b}.provider
   and ${a}.item is not distinct from ${b}.item`;

async function mismatches(admin: Client, text: string): Promise<unknown[]> {
  return (await admin.query<object>(text)).rows;
}

export async function assertReconciled(
  admin: Client,
  { migratedHistory = false } = {},
): Promise<void> {
  const scopedRows = scoped(
    migratedHistory
      ? "case when p.outcome = 'failed' then 0::bigint else p.settled end"
      : 'p.settled',
  );
  const problems: Record<string, unknown[]> = {};
  const check = async (name: string, text: string) => {
    const rows = await mismatches(admin, text);
    if (rows.length > 0) {
      problems[name] = rows.slice(0, 5);
    }
  };

  await check(
    'meters',
    `with expected as (
       select mode, account_id, source, provider, item, sum(settled) as settled, sum(held) as held
       from (${scopedRows}) s group by 1, 2, 3, 4, 5)
     select e.*, m.settled_microusd as actual_settled, m.held_microusd as actual_held
     from expected e full join usage_meter m on ${sameKey('e', 'm')}
     where coalesce(e.settled, 0) <> coalesce(m.settled_microusd, 0)
        or coalesce(e.held, 0) <> coalesce(m.held_microusd, 0)`,
  );
  await check(
    'meter days',
    `with expected as (
       select mode, account_id, source, provider, item, opened_day as day, sum(settled) as settled
       from (${scopedRows}) s group by 1, 2, 3, 4, 5, 6),
     actual as (
       select m.mode, m.account_id, m.source, m.provider, m.item, d.day, d.settled_microusd as settled
       from usage_meter_day d join usage_meter m on m.id = d.meter_id)
     select e.*, a.settled as actual_settled
     from expected e full join actual a on ${sameKey('e', 'a')} and e.day = a.day
     where coalesce(e.settled, 0) <> coalesce(a.settled, 0)`,
  );
  await check(
    'windows',
    `with expected as (
       select ow.limit_id, ow.starts_at, coalesce(sum(a.settled_microusd), 0) as settled
       from usage_operation_window ow
       join usage_limit l on l.id = ow.limit_id
       join usage_operation o on o.id = ow.operation_id
       left join usage_allocation a on a.operation_id = o.id
         and (l.source is null or l.source = a.source) and (l.provider is null or l.provider = a.provider)
         and (l.item is null or l.item = a.item)
       group by 1, 2)
     select w.limit_id, w.starts_at, w.settled_microusd as actual, e.settled as expected
     from usage_limit_window w left join expected e on e.limit_id = w.limit_id and e.starts_at = w.starts_at
     where w.settled_microusd <> coalesce(e.settled, 0)`,
  );
  // The stored row is the attribution (USG-64); whether the operation's wall-clock admission time
  // lies inside the window is not checked, because a backward clock step may legitimately place it
  // just before the window's start (PROPOSAL, "Why this is deterministic").
  await check(
    'window attributions',
    `select ow.operation_id, ow.limit_id from usage_operation_window ow
     join usage_operation o on o.id = ow.operation_id
     join usage_limit l on l.id = ow.limit_id
     join usage_limit_window w on w.limit_id = ow.limit_id and w.starts_at = ow.starts_at
     where o.account_id is distinct from l.account_id or o.mode <> l.mode
        or not exists (select 1 from usage_allocation a where a.operation_id = o.id
             and (l.source is null or l.source = a.source) and (l.provider is null or l.provider = a.provider)
             and (l.item is null or l.item = a.item))`,
  );
  await check(
    'windows overlap',
    `select a.limit_id, a.starts_at from usage_limit_window a join usage_limit_window b
       on a.limit_id = b.limit_id and a.starts_at < b.starts_at and a.ends_at > b.starts_at`,
  );
  await check(
    'recorded windows complete',
    // A limit set before an operation was admitted records the window the operation was counted in.
    `select o.id as operation_id, l.id as limit_id
     from usage_operation o join usage_limit l
       on l.mode = o.mode and l.account_id = o.account_id and l."window" = 'elapsed'
       and l.retired_at is null
       and (select min(changed_at) from usage_limit_change c where c.limit_id = l.id) < o.opened_at
     where exists (select 1 from usage_allocation a where a.operation_id = o.id
         and (l.source is null or l.source = a.source) and (l.provider is null or l.provider = a.provider)
         and (l.item is null or l.item = a.item))
       and not exists (select 1 from usage_operation_window ow where ow.operation_id = o.id and ow.limit_id = l.id)`,
  );
  await check(
    'allocations',
    `select a.operation_id, a.source, a.provider, a.item
     from usage_allocation a
     where a.reserved_microusd <> coalesce((select sum(t.amount_microusd) from usage_attempt t
         where t.operation_id = a.operation_id and t.source = a.source and t.provider = a.provider
           and t.item = a.item and t.state in ('reserved', 'authorized')), 0)
        or a.settled_microusd <> coalesce((select sum(t.cost_microusd) from usage_attempt t
         where t.operation_id = a.operation_id and t.source = a.source and t.provider = a.provider
           and t.item = a.item and t.state = 'settled'), 0)`,
  );
  await check(
    'settlement ledger',
    `select t.id, t.cost_microusd from usage_attempt t
     where coalesce(t.cost_microusd, 0) <> coalesce((select sum(s.delta_microusd) from usage_settlement s
         where s.attempt_id = t.id), 0)`,
  );
  await check(
    'operation caps',
    `select o.id from usage_operation o
     where exists (select 1 from usage_allocation a where a.operation_id = o.id)
       and o.cap_microusd <> (select sum(a.cap_microusd) from usage_allocation a where a.operation_id = o.id)`,
  );
  assert.deepEqual(problems, {}, `not reconciled: ${show(problems)}`);
}
