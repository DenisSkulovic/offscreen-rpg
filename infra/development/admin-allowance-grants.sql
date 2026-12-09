-- Everything the local `game_admin_allowance` login may do, and nothing else. Applied by local Admin
-- setup and by the Usage native fixture after the role exists and migrations ran; neither adds grants.
-- The queries that need these columns are in packages/commerce/usage/src (account-administration.ts,
-- db/queries.ts, admin.ts:publishPolicyInTransaction). No table-wide grants: a new column stays closed.
-- Never add INSERT on usage_admin_action.attempt_id or incident_id. Without them this login cannot
-- write an incident acknowledgment or reconciliation receipt, so it cannot clear a spending hold.
GRANT CONNECT ON DATABASE game TO game_admin_allowance;
GRANT USAGE ON SCHEMA public TO game_admin_allowance;

GRANT SELECT (id, owner_user_id, enabled, revision) ON usage_account TO game_admin_allowance;
GRANT SELECT (id, transport, mode, revision, last_resume_revision) ON usage_lane TO game_admin_allowance;
GRANT SELECT (lane_id, scope_kind, scope_key, revision, rules, digest) ON usage_policy_revision TO game_admin_allowance;
GRANT SELECT (id, account_id, lane_id, cap_microusd, closed_to_new_at, capability, route_id, provider_id, model_id, purpose) ON usage_operation TO game_admin_allowance;
GRANT SELECT (id, operation_id, lane_id, state, actual_usd, reserved_microusd, dispatch_committed_at) ON usage_attempt TO game_admin_allowance;
GRANT SELECT (id, attempt_id, requires_hold, hold_lane_revision) ON usage_observation TO game_admin_allowance;
GRANT SELECT (id, kind, operator_id, lane_id, account_id, scope_kind, scope_key, expected_revision, result_revision, command_digest, evidence_digest, resolution_evidence, incident_id) ON usage_admin_action TO game_admin_allowance;

GRANT INSERT (lane_id, scope_kind, scope_key, revision, rules, digest, actor_id, evidence_digest, created_at) ON usage_policy_revision TO game_admin_allowance;
GRANT INSERT (id, kind, operator_id, lane_id, account_id, scope_kind, scope_key, expected_revision, result_revision, command_digest, evidence_digest, resolution_evidence, reason, created_at) ON usage_admin_action TO game_admin_allowance;
