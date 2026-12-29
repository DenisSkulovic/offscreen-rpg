-- Everything the local `game_admin_allowance` login may do, and nothing else. Applied by local Admin
-- setup after the role exists and migrations ran; it adds no other grants. The queries that need these
-- columns are Usage's `readAccountUsage`, `readAccountSpending`, `listUsageAccounts` (reading/, counting/, reconciling/, reports/) and `setLimit` (limiting/),
-- called by packages/domain/admin. No table-wide grants: a new column stays closed. Drizzle names every
-- column of an insert, so inserts list them all. This login opens, reserves, settles and resolves nothing.
GRANT CONNECT ON DATABASE game TO game_admin_allowance;
GRANT USAGE ON SCHEMA public TO game_admin_allowance;

GRANT SELECT (id, user_id, created_at) ON usage_account TO game_admin_allowance;
GRANT SELECT (id, mode, account_id, source, provider, item, "window", duration_minutes, amount_microusd, version, retired_at, updated_at) ON usage_limit TO game_admin_allowance;
GRANT SELECT (change_id, limit_id, version, kind, previous_microusd, amount_microusd, operator_id, reason, changed_at) ON usage_limit_change TO game_admin_allowance;
GRANT SELECT (id, mode, account_id, source, provider, item, scope_key, settled_microusd, held_microusd) ON usage_meter TO game_admin_allowance;
GRANT SELECT (meter_id, day, settled_microusd) ON usage_meter_day TO game_admin_allowance;
GRANT SELECT (change_id, account_id, version, frozen, operator_id, reason, changed_at) ON usage_freeze_change TO game_admin_allowance;
GRANT SELECT (limit_id, starts_at, ends_at, settled_microusd) ON usage_limit_window TO game_admin_allowance;
GRANT SELECT (id, mode, account_id, opened_at, closed_at) ON usage_operation TO game_admin_allowance;
GRANT SELECT (operation_id, settled_microusd) ON usage_allocation TO game_admin_allowance;
GRANT SELECT (operation_id, state, cost_microusd, reconcile_after) ON usage_attempt TO game_admin_allowance;

GRANT INSERT (id, mode, account_id, source, provider, item, "window", duration_minutes, amount_microusd, version, retired_at, updated_at) ON usage_limit TO game_admin_allowance;
GRANT UPDATE (amount_microusd, version, retired_at, updated_at) ON usage_limit TO game_admin_allowance;
GRANT INSERT (change_id, limit_id, version, kind, previous_microusd, amount_microusd, operator_id, reason, changed_at) ON usage_limit_change TO game_admin_allowance;
GRANT INSERT (id, user_id, created_at) ON usage_account TO game_admin_allowance;
GRANT INSERT (change_id, account_id, version, frozen, operator_id, reason, changed_at) ON usage_freeze_change TO game_admin_allowance;
