-- USG-22, USG-40, MEX-18: no call is held over money. The flags go; a settlement record is a charge or its
-- correction and needs no kind or reason. Records that moved no money stay, recognised by their absent
-- seq. A held call is an authorized one: recovery settles it from its attempt. Recovery passes over a story
-- attempt that is final, so a call still open under one is settled here at its reservation, as an estimate
-- (MEX-27): the totals move from held to settled by that amount (USG-38).
-- Every process that settles a call or reads Usage (Worker, API, Admin, operator commands) stops before
-- this: code from before it writes the kind and reads the flags.
DROP TABLE "usage_flag";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP CONSTRAINT "usage_settlement_kind_check";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP CONSTRAINT "usage_settlement_reason_check";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP COLUMN "reason";--> statement-breakpoint
ALTER TABLE "model_call" DROP CONSTRAINT "model_call_state_check";--> statement-breakpoint
WITH due AS (
  SELECT u.id, u.operation_id, u.source, u.provider, u.item, u.amount_microusd AS amount,
    o.mode, o.account_id, o.opened_day
  FROM model_call c
  JOIN story_attempt s ON s.operation_id = c.operation_id AND s.state IN ('published','failed','fenced')
  JOIN usage_attempt u ON u.operation_id = c.operation_id AND u.attempt_key = c.reservation_key AND u.state = 'authorized'
  JOIN usage_operation o ON o.id = u.operation_id
  WHERE c.state IN ('held','authorized')
), attempts AS (
  UPDATE usage_attempt u SET state = 'settled', cost_microusd = d.amount, cost_usd = d.amount / 1000000.0,
    cost_basis = 'estimated', ended_at = now()
  FROM due d WHERE u.id = d.id
), ledger AS (
  INSERT INTO usage_settlement (id, attempt_id, seq, delta_microusd, cost_usd, basis, reporter)
  SELECT gen_random_uuid(), id, 1, amount, amount / 1000000.0, 'estimated', 'migration' FROM due
), allocations AS (
  UPDATE usage_allocation a SET settled_microusd = a.settled_microusd + d.amount, reserved_microusd = a.reserved_microusd - d.amount
  FROM (SELECT operation_id, source, provider, item, sum(amount)::bigint AS amount FROM due GROUP BY 1, 2, 3, 4) d
  WHERE (a.operation_id, a.source, a.provider, a.item) = (d.operation_id, d.source, d.provider, d.item)
), moved AS (
  SELECT m.id, d.opened_day, sum(d.amount)::bigint AS amount
  FROM due d JOIN usage_meter m ON m.mode = d.mode AND (m.account_id IS NULL OR m.account_id = d.account_id)
    AND (m.source IS NULL OR m.source = d.source) AND (m.provider IS NULL OR m.provider = d.provider)
    AND (m.item IS NULL OR m.item = d.item)
  GROUP BY 1, 2
), meters AS (
  UPDATE usage_meter m SET settled_microusd = m.settled_microusd + d.amount, held_microusd = m.held_microusd - d.amount
  FROM (SELECT id, sum(amount)::bigint AS amount FROM moved GROUP BY 1) d WHERE m.id = d.id
), days AS (
  INSERT INTO usage_meter_day AS t (meter_id, day, settled_microusd) SELECT id, opened_day, amount FROM moved
  ON CONFLICT (meter_id, day) DO UPDATE SET settled_microusd = t.settled_microusd + excluded.settled_microusd
)
UPDATE usage_limit_window w SET settled_microusd = w.settled_microusd + d.amount
FROM (
  SELECT ow.limit_id, ow.starts_at, sum(due.amount)::bigint AS amount
  FROM due JOIN usage_operation_window ow ON ow.operation_id = due.operation_id
  JOIN usage_limit l ON l.id = ow.limit_id AND (l.source IS NULL OR l.source = due.source)
    AND (l.provider IS NULL OR l.provider = due.provider) AND (l.item IS NULL OR l.item = due.item)
  GROUP BY 1, 2
) d WHERE w.limit_id = d.limit_id AND w.starts_at = d.starts_at;--> statement-breakpoint
UPDATE model_call c SET state = u.state
FROM story_attempt s, usage_attempt u
WHERE s.operation_id = c.operation_id AND s.state IN ('published','failed','fenced')
  AND u.operation_id = c.operation_id AND u.attempt_key = c.reservation_key
  AND c.state IN ('held','authorized') AND u.state IN ('settled','released');--> statement-breakpoint
UPDATE "model_call" SET "state" = 'authorized' WHERE "state" = 'held';--> statement-breakpoint
ALTER TABLE "model_call" ADD CONSTRAINT "model_call_state_check" CHECK (state in ('recorded','reserved','authorized','accepted','settled','released'));
