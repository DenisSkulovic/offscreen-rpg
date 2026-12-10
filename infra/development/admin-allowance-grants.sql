-- Everything the local `game_admin_allowance` login may do, and nothing else. Applied by local Admin
-- setup after the role exists and migrations ran; it adds no other grants. The queries that need these
-- columns are Usage's `readAccountUsage` (reads.ts, totals.ts:limitUsage) and `setLimit` (totals.ts),
-- called by packages/domain/admin. No table-wide grants: a new column stays closed. Drizzle names every
-- column of an insert, so inserts list them all. This login opens, reserves, settles and resolves nothing.
GRANT CONNECT ON DATABASE game TO game_admin_allowance;
GRANT USAGE ON SCHEMA public TO game_admin_allowance;

GRANT SELECT (id, user_id, enabled, created_at) ON usage_account TO game_admin_allowance;
GRANT SELECT (id, mode, account_id, "window", amount_microusd, version, updated_at) ON usage_limit TO game_admin_allowance;
GRANT SELECT (change_id, limit_id, version, previous_microusd, amount_microusd, operator_id, reason, changed_at) ON usage_limit_change TO game_admin_allowance;
GRANT SELECT (mode, account_id, day, settled_microusd, held_microusd) ON usage_total TO game_admin_allowance;
GRANT SELECT (id, account_id, mode, outcome) ON usage_operation TO game_admin_allowance;
GRANT SELECT (operation_id, source, cost_microusd) ON usage_attempt TO game_admin_allowance;

GRANT INSERT (id, mode, account_id, "window", amount_microusd, version, updated_at) ON usage_limit TO game_admin_allowance;
GRANT UPDATE (amount_microusd, version, updated_at) ON usage_limit TO game_admin_allowance;
GRANT INSERT (change_id, limit_id, version, previous_microusd, amount_microusd, operator_id, reason, changed_at) ON usage_limit_change TO game_admin_allowance;
