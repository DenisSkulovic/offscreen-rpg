-- Synthetic history for the USG-49 measurement. Tokens {{...}} are replaced by measure.mjs.
-- Every row is consistent with the others: meters, meter days and elapsed windows are
-- aggregated from the same allocations by the same rules as the reconciliation helper.
set synchronous_commit = off;
set max_parallel_workers_per_gather = 0;
set work_mem = '512MB';
set maintenance_work_mem = '1GB';
select setseed(0.49);

create function pg_temp.uid(text) returns uuid language sql immutable as
$$ select (substr(md5($1), 1, 12) || '4' || substr(md5($1), 14, 3) || '8' || substr(md5($1), 18))::uuid $$;
create temp table param as select now() as t0;

-- Routes: six shared bulk routes and eight all-distinct routes of the worst case.
create temp table routes (idx int primary key, source text, provider text, item text);
insert into routes values
  (1, 'llm', 'openrouter', 'model-a'), (2, 'llm', 'openrouter', 'model-b'),
  (3, 'llm', 'anthropic', 'model-c'), (4, 'image', 'fal', 'model-d'),
  (5, 'speech', 'eleven', 'voice-e'), (6, 'embedding', 'openrouter', 'model-f');
insert into routes select 100 + g, 'w-src-' || g, 'w-prov-' || g, 'w-item-' || g from generate_series(1, 8) g;

-- Accounts.
insert into usage_account (id, user_id, enabled)
  select pg_temp.uid('acct' || g), 'user-' || g, true from generate_series(1, {{ACCOUNTS}}) g;
insert into usage_account (id, user_id, enabled) values (pg_temp.uid('target'), 'user-target', true);

-- Limits. The platform and the target account have 32 active limits each over the five scope shapes.
create temp table scopes (source text, provider text, item text);
insert into scopes values
  (null, null, null),
  ('w-src-1', null, null), (null, 'w-prov-2', null), ('w-src-3', 'w-prov-3', null),
  ('w-src-4', 'w-prov-4', 'w-item-4'), ('w-src-5', null, null), (null, 'w-prov-6', null),
  ('w-src-7', 'w-prov-7', 'w-item-7');
insert into usage_limit (id, mode, account_id, source, provider, item, "window", duration_minutes, amount_microusd, version)
  select gen_random_uuid(), 'scripted', null, s.source, s.provider, s.item, w, null, 1000000000000000, 1
  from scopes s cross join unnest(array['lifetime', 'day', 'week', 'month']) w;
insert into usage_limit (id, mode, account_id, source, provider, item, "window", duration_minutes, amount_microusd, version)
  select gen_random_uuid(), 'scripted', pg_temp.uid('target'), s.source, s.provider, s.item, w.name, w.minutes, 100000000000000, 1
  from scopes s cross join (values ('lifetime', null::int), ('month', null), ('elapsed', 60), ('elapsed', 300)) w(name, minutes);
insert into usage_limit (id, mode, account_id, source, provider, item, "window", duration_minutes, amount_microusd, version)
  select gen_random_uuid(), 'scripted', a.id, null, null, null, w, null, 100000000000000, 1
  from usage_account a cross join unnest(array['lifetime', 'month']) w where a.user_id <> 'user-target';
insert into usage_limit_change (change_id, limit_id, version, kind, previous_microusd, amount_microusd, operator_id, reason, changed_at)
  select gen_random_uuid(), id, 1, 'set', null, amount_microusd, 'load', 'usg-49 load', (select t0 from param) - interval '401 days'
  from usage_limit;

-- Operations: bulk history over the accounts and the target account's own history, one operation
-- per 330 minutes so that no two of its elapsed windows overlap.
create temp table ops as
select 'b' || i as key, pg_temp.uid('opb' || i) as id,
       pg_temp.uid('acct' || (1 + (i::bigint * 7919) % {{ACCOUNTS}})) as account_id,
       (select t0 from param) - interval '1 day' - random() * interval '398 days' as opened_at,
       1 + (i % 6) as ra,
       1 + ((i % 6) + 1 + (i / 5) % 5) % 6 as rb,
       i % 5 = 0 as two, i % 20 = 0 as failed, i % 25 = 0 as released, i as n
from generate_series(1, {{BULK}}) i
union all
select 't' || k, pg_temp.uid('opt' || k), pg_temp.uid('target'),
       (select t0 from param) - interval '399 days' + k * interval '330 minutes',
       101 + k % 8, 101 + (k + 3) % 8, k % 5 = 0, k % 20 = 0, k % 25 = 0, k
from generate_series(0, {{TARGET}} - 1) k;
alter table ops add column opened_day date;
update ops set opened_day = (opened_at at time zone 'Europe/Vilnius')::date;

create temp table alloc as
select o.key, o.id as op_id, o.account_id, o.opened_at, o.opened_day, o.failed, 1 as ord, r.source, r.provider, r.item,
       1000 + (o.n * 37) % 9000 as settled
from ops o join routes r on r.idx = o.ra
union all
select o.key, o.id, o.account_id, o.opened_at, o.opened_day, o.failed, 2, r.source, r.provider, r.item,
       500 + (o.n * 91) % 4000
from ops o join routes r on r.idx = o.rb where o.two;

insert into usage_operation (id, task_key, mode, account_id, cap_microusd, max_attempts, deadline, actor_id, purpose,
                             story_id, execution, opened_at, opened_day, closed_at, outcome, attempt_count)
  select o.id, 'load-' || o.key, 'scripted', o.account_id, sum(a.settled * 2), 3, o.opened_at + interval '1 hour',
         'load', 'story-play', null, 'exec-' || o.key, o.opened_at, o.opened_day, o.opened_at + interval '5 seconds',
         case when o.failed then 'failed' else 'delivered' end, case when o.released then 2 else 1 end
  from ops o join alloc a on a.op_id = o.id group by o.id, o.key, o.account_id, o.opened_at, o.opened_day, o.failed, o.released;
insert into usage_allocation (operation_id, source, provider, item, cap_microusd, settled_microusd, reserved_microusd)
  select op_id, source, provider, item, settled * 2, settled, 0 from alloc;
insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state, effect_id,
                           cost_usd, cost_microusd, created_at, authorized_at, ended_at)
  select pg_temp.uid(key || 'a' || ord), op_id, 'a' || ord, source, provider, item, settled, 'settled', key || '-e' || ord,
         settled::numeric / 1000000, settled, opened_at + interval '1 second', opened_at + interval '2 seconds',
         opened_at + interval '3 seconds'
  from alloc;
insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state, created_at, ended_at)
  select pg_temp.uid(a.key || 'r1'), a.op_id, 'r1', a.source, a.provider, a.item, 1000, 'released',
         a.opened_at + interval '4 seconds', a.opened_at + interval '5 seconds'
  from alloc a join ops o on o.id = a.op_id where a.ord = 1 and o.released;
insert into usage_settlement (id, attempt_id, kind, effect_id, cost_usd, reporter, recorded_at)
  select gen_random_uuid(), pg_temp.uid(key || 'a' || ord), 'charged', key || '-e' || ord, settled::numeric / 1000000,
         'runtime', opened_at + interval '3 seconds'
  from alloc;

-- Meters and meter days: each allocation moves its payer's and the platform's five scopes.
create temp table dayagg as
select payer, source, provider, item, opened_day as day, sum(settled) as settled
from (
  select case when p.pyr = 0 then null else a.account_id end as payer, k.source, k.provider, k.item, a.opened_day,
         case when p.pyr = 1 and a.failed then 0 else a.settled end as settled
  from alloc a cross join (values (0), (1)) p(pyr)
  cross join lateral (values (null::text, null::text, null::text), (a.source, null, null), (null, a.provider, null),
                             (a.source, a.provider, null), (a.source, a.provider, a.item)) k(source, provider, item)
) x group by 1, 2, 3, 4, 5;
create temp table meterset as
select gen_random_uuid() as id, payer, source, provider, item, sum(settled) as settled
from dayagg group by payer, source, provider, item;
insert into usage_meter (id, mode, account_id, source, provider, item, settled_microusd, held_microusd)
  select id, 'scripted', payer, source, provider, item, settled, 0 from meterset;
insert into usage_meter_day (meter_id, day, settled_microusd)
  select m.id, d.day, d.settled from dayagg d join meterset m
    on coalesce(d.payer, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(m.payer, '00000000-0000-0000-0000-000000000000'::uuid)
   and coalesce(d.source, '') = coalesce(m.source, '') and coalesce(d.provider, '') = coalesce(m.provider, '')
   and coalesce(d.item, '') = coalesce(m.item, '');

-- Elapsed windows of the target account: one per operation and limit whose scope the operation touches.
create temp table tw as
select l.id as limit_id, o.id as op_id, o.opened_at as starts_at, l.duration_minutes,
       sum(case when o.failed then 0 else a.settled end) as settled
from usage_limit l
join ops o on o.account_id = l.account_id
join alloc a on a.op_id = o.id
  and (l.source is null or l.source = a.source) and (l.provider is null or l.provider = a.provider)
  and (l.item is null or l.item = a.item)
where l."window" = 'elapsed'
group by l.id, o.id, o.opened_at, l.duration_minutes;
insert into usage_limit_window (limit_id, starts_at, ends_at, settled_microusd)
  select limit_id, starts_at, starts_at + make_interval(mins => duration_minutes), settled from tw;
insert into usage_operation_window (operation_id, limit_id, starts_at) select op_id, limit_id, starts_at from tw;

vacuum analyze;
